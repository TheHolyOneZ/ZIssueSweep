use std::collections::HashMap;

use rusqlite::{Connection, OptionalExtension, params};
use zis_model::{
    AccountId, Actor, Check, CheckStatus, ChecksState, Comment, FileDiff, FileStatus, ItemDetail, ItemId,
    ItemRef, MergeMethod, Mergeable, PrDetail, ReactionContent, ReactionGroup, RepoId, Review, ReviewState,
    TimelineEvent, remote::RemoteDetail,
};

use crate::{ApplyMode, Store, StoreError, StoreResult, WriteCtx, summaries_by_ids};

fn reactions_for(c: &Connection, subjects: &[String]) -> StoreResult<HashMap<String, Vec<ReactionGroup>>> {
    let mut out: HashMap<String, Vec<ReactionGroup>> = HashMap::new();
    if subjects.is_empty() {
        return Ok(out);
    }
    let mut stmt = c.prepare(
        "SELECT subject_node, content, count, viewer_reacted FROM reactions WHERE subject_node IN rarray(?1)",
    )?;
    let rows = stmt.query_map([crate::text_array(subjects)], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?, r.get::<_, bool>(3)?))
    })?;
    for row in rows {
        let (subject, content, count, viewer) = row?;
        if let Some(content) = ReactionContent::parse(&content) {
            out.entry(subject).or_default().push(ReactionGroup {
                content,
                count,
                viewer_has_reacted: viewer,
            });
        }
    }
    for groups in out.values_mut() {
        groups.sort_by_key(|g| ReactionContent::ALL.iter().position(|c| *c == g.content));
    }
    Ok(out)
}

fn avatar(c: &Connection, host: &str, login: Option<String>) -> Option<Actor> {
    let login = login?;
    let avatar_url = c
        .query_row("SELECT avatar_url FROM users WHERE host=?1 AND login=?2", params![host, login], |r| {
            r.get(0)
        })
        .optional()
        .ok()
        .flatten()
        .unwrap_or_default();
    Some(Actor { login, avatar_url })
}

pub fn load_detail(c: &Connection, id: ItemId) -> StoreResult<ItemDetail> {
    let summary =
        summaries_by_ids(c, &[id])?.pop().ok_or_else(|| StoreError::NotFound(format!("item {id}")))?;
    let (host, node_id, body, body_html, can_update, did_author, synced_at, repo_id): (
        String,
        String,
        String,
        Option<String>,
        bool,
        bool,
        Option<i64>,
        RepoId,
    ) = c.query_row(
        "SELECT host, node_id, body, body_html, viewer_can_update, viewer_did_author, detail_synced_at, repo_id
         FROM items WHERE id=?1",
        [id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?)),
    )?;

    let mut comments = Vec::new();
    {
        let mut stmt = c.prepare(
            "SELECT node_id, url, author, author_association, body, body_html, created_at, updated_at, edited,
                    minimized, reply_to, viewer_can_update, viewer_can_delete, viewer_did_author, local_state
             FROM comments WHERE item_id=?1 AND local_state != 3 ORDER BY created_at, id",
        )?;
        let rows = stmt.query_map([id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, Option<String>>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, i64>(6)?,
                r.get::<_, i64>(7)?,
                r.get::<_, bool>(8)?,
                r.get::<_, Option<String>>(9)?,
                r.get::<_, Option<String>>(10)?,
                (r.get::<_, bool>(11)?, r.get::<_, bool>(12)?, r.get::<_, bool>(13)?, r.get::<_, i64>(14)?),
            ))
        })?;
        for row in rows {
            let (node, url, author, assoc, body, html, created, updated, edited, minimized, reply_to, flags) =
                row?;
            let html = if html.trim().is_empty() && !body.trim().is_empty() {
                crate::util::markdown_to_html(&body)
            } else {
                html
            };
            comments.push(Comment {
                id: node,
                url,
                author: avatar(c, &host, author),
                author_association: assoc,
                body,
                body_html: html,
                created_at: created,
                updated_at: updated,
                edited,
                minimized,
                viewer_can_update: flags.0,
                viewer_can_delete: flags.1,
                viewer_did_author: flags.2,
                reactions: Vec::new(),
                reply_to,
                pending: flags.3 == 1,
            });
        }
    }
    let mut subjects: Vec<String> = comments.iter().map(|c| c.id.clone()).collect();
    subjects.push(node_id.clone());
    let mut reactions = reactions_for(c, &subjects)?;
    for comment in &mut comments {
        comment.reactions = reactions.remove(&comment.id).unwrap_or_default();
    }
    let item_reactions = reactions.remove(&node_id).unwrap_or_default();

    let mut timeline: Vec<TimelineEvent> = Vec::new();
    {
        let mut stmt = c.prepare("SELECT payload FROM timeline_events WHERE item_id=?1 ORDER BY at")?;
        let rows = stmt.query_map([id], |r| r.get::<_, String>(0))?;
        for row in rows {
            if let Ok(ev) = serde_json::from_str(&row?) {
                timeline.push(ev);
            }
        }
    }

    let mut reviews = Vec::new();
    {
        let mut stmt = c.prepare(
            "SELECT node_id, author, state, body, body_html, submitted_at, url FROM pr_reviews
             WHERE item_id=?1 ORDER BY submitted_at",
        )?;
        let rows = stmt.query_map([id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, i64>(5)?,
                r.get::<_, String>(6)?,
            ))
        })?;
        for row in rows {
            let (node, author, state, body, html, at, url) = row?;
            reviews.push(Review {
                id: node,
                author: avatar(c, &host, author),
                state: ReviewState::parse(&state),
                body,
                body_html: html,
                submitted_at: at,
                url,
            });
        }
    }

    let mut sub_issues = Vec::new();
    {
        let mut stmt = c.prepare("SELECT child_ref FROM sub_issues WHERE parent_id=?1 ORDER BY position")?;
        let rows = stmt.query_map([id], |r| r.get::<_, String>(0))?;
        for row in rows {
            if let Ok(r) = serde_json::from_str::<ItemRef>(&row?) {
                sub_issues.push(r);
            }
        }
    }

    let pr = c
        .query_row(
            "SELECT head_ref, base_ref, head_oid, mergeable, merge_state, viewer_can_merge, merge_methods, commits,
                    auto_merge FROM pr_meta WHERE item_id=?1",
            [id],
            |r| {
                Ok(PrDetail {
                    head_ref: r.get(0)?,
                    base_ref: r.get(1)?,
                    head_sha: r.get(2)?,
                    mergeable: Mergeable::parse(&r.get::<_, String>(3)?),
                    merge_state: r.get(4)?,
                    viewer_can_merge: r.get(5)?,
                    merge_methods: serde_json::from_str(&r.get::<_, String>(6)?).unwrap_or_else(|_| {
                        vec![MergeMethod::Merge, MergeMethod::Squash, MergeMethod::Rebase]
                    }),
                    checks: Vec::new(),
                    review_requests: Vec::new(),
                    commits: r.get(7)?,
                    auto_merge: r.get(8)?,
                })
            },
        )
        .optional()?
        .map(|mut pr| -> StoreResult<PrDetail> {
            let mut stmt = c.prepare(
                "SELECT name, status, state, url, summary, started_at, completed_at FROM pr_checks
                 WHERE item_id=?1 ORDER BY state='failure' DESC, state='pending' DESC, lower(name)",
            )?;
            pr.checks = stmt
                .query_map([id], |r| {
                    Ok(Check {
                        name: r.get(0)?,
                        status: match r.get::<_, String>(1)?.as_str() {
                            "queued" => CheckStatus::Queued,
                            "in_progress" => CheckStatus::InProgress,
                            _ => CheckStatus::Completed,
                        },
                        state: ChecksState::parse(&r.get::<_, String>(2)?).unwrap_or(ChecksState::Neutral),
                        url: r.get(3)?,
                        summary: r.get(4)?,
                        started_at: r.get(5)?,
                        completed_at: r.get(6)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            let mut stmt = c.prepare("SELECT reviewer FROM pr_review_requests WHERE item_id=?1")?;
            pr.review_requests = stmt.query_map([id], |r| r.get(0))?.collect::<Result<Vec<_>, _>>()?;
            Ok(pr)
        })
        .transpose()?;

    let act_as: Vec<AccountId> = {
        let mut stmt = c.prepare(
            "SELECT a.account_id FROM repo_access a JOIN accounts x ON x.id = a.account_id
             WHERE a.repo_id=?1 AND x.enabled=1 ORDER BY x.position",
        )?;
        stmt.query_map([repo_id], |r| r.get(0))?.collect::<Result<Vec<_>, _>>()?
    };
    let note: String = c
        .query_row("SELECT note FROM plans WHERE item_id=?1", [id], |r| r.get(0))
        .optional()?
        .unwrap_or_default();

    Ok(ItemDetail {
        summary,
        node_id,
        body_html: body_html
            .filter(|h| !h.trim().is_empty())
            .unwrap_or_else(|| crate::util::markdown_to_html(&body)),
        viewer_can_update: can_update,
        viewer_did_author: did_author,
        reactions: item_reactions,
        comments,
        timeline,
        reviews,
        sub_issues,
        pr,
        act_as,
        synced_at,
        note,
        body,
    })
}

fn save_detail_rows(ctx: &mut WriteCtx<'_>, id: ItemId, host: &str, d: &RemoteDetail) -> StoreResult<()> {
    if let Some(html) = &d.item.body_html {
        ctx.tx.execute("UPDATE items SET body_html=?2 WHERE id=?1", params![id, html])?;
    }
    for c in &d.comments {
        crate::upsert_comment(ctx, host, id, c)?;
    }
    if d.comments_complete {
        let keep: Vec<String> = d.comments.iter().map(|c| c.node_id.clone()).collect();
        ctx.tx.execute(
            "DELETE FROM comments WHERE item_id=?1 AND local_state = 0 AND node_id NOT IN rarray(?2)",
            params![id, crate::text_array(&keep)],
        )?;
    }
    let node_id: String = ctx.tx.query_row("SELECT node_id FROM items WHERE id=?1", [id], |r| r.get(0))?;
    crate::replace_reactions(ctx, &node_id, &d.reactions)?;
    ctx.tx.execute("DELETE FROM timeline_events WHERE item_id=?1", [id])?;
    for (node, ev) in &d.timeline {
        ctx.tx.execute(
            "INSERT OR REPLACE INTO timeline_events(item_id, node_id, at, payload) VALUES(?1,?2,?3,?4)",
            params![id, node, ev.at(), serde_json::to_string(ev)?],
        )?;
    }
    for r in &d.reviews {
        crate::upsert_review(ctx, host, id, r)?;
    }
    if d.item.pr.is_some() {
        ctx.tx.execute("DELETE FROM pr_checks WHERE item_id=?1", [id])?;
        for ch in &d.checks {
            ctx.tx.execute(
                "INSERT OR REPLACE INTO pr_checks(item_id, name, status, state, url, summary, started_at, completed_at)
                 VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",
                params![
                    id,
                    ch.name,
                    match ch.status {
                        CheckStatus::Queued => "queued",
                        CheckStatus::InProgress => "in_progress",
                        CheckStatus::Completed => "completed",
                    },
                    ch.state.as_str(),
                    ch.url,
                    ch.summary,
                    ch.started_at,
                    ch.completed_at
                ],
            )?;
        }
        ctx.tx.execute(
            "UPDATE pr_meta SET merge_methods=?2, checks_synced_at=?3 WHERE item_id=?1",
            params![id, serde_json::to_string(&d.merge_methods)?, ctx.now],
        )?;
    }
    ctx.tx.execute("DELETE FROM sub_issues WHERE parent_id=?1", [id])?;
    for (pos, s) in d.sub_issues.iter().enumerate() {
        let child_id: Option<i64> = ctx
            .tx
            .query_row("SELECT id FROM items WHERE host=?1 AND node_id=?2", params![host, s.node_id], |r| {
                r.get(0)
            })
            .optional()?;
        let r = ItemRef {
            id: child_id,
            kind: s.kind,
            repo_full_name: s.repo_full_name.clone(),
            number: s.number,
            title: s.title.clone(),
            state: s.state,
            url: s.url.clone(),
        };
        ctx.tx.execute(
            "INSERT OR REPLACE INTO sub_issues(parent_id, position, child_node_id, child_ref) VALUES(?1,?2,?3,?4)",
            params![id, pos as i64, s.node_id, serde_json::to_string(&r)?],
        )?;
    }
    ctx.tx.execute(
        "UPDATE items SET detail_synced_at=?2, comments_complete=?3 WHERE id=?1",
        params![id, ctx.now, d.comments_complete],
    )?;
    crate::refresh_fts(ctx, id)?;
    ctx.touch_detail(id);
    Ok(())
}

impl Store {
    pub async fn detail(&self, id: ItemId) -> StoreResult<ItemDetail> {
        self.read(move |c| load_detail(c, id)).await
    }

    pub async fn save_detail(
        &self,
        account: AccountId,
        epoch: u64,
        repo_id: RepoId,
        detail: RemoteDetail,
    ) -> StoreResult<ItemId> {
        let report =
            self.apply_items(account, epoch, repo_id, vec![detail.item.clone()], ApplyMode::Targeted).await?;
        let id = *report.touched.first().ok_or_else(|| StoreError::NotFound("item".into()))?;
        self.write(zis_model::ChangeReason::Sync, move |ctx| {
            ctx.guard(account, epoch)?;
            let host: String = ctx.tx.query_row("SELECT host FROM items WHERE id=?1", [id], |r| r.get(0))?;
            save_detail_rows(ctx, id, &host, &detail)?;
            Ok(())
        })
        .await?;
        Ok(id)
    }

    pub async fn pr_files(&self, id: ItemId) -> StoreResult<Option<(String, Vec<FileDiff>)>> {
        self.read(move |c| {
            let mut stmt = c.prepare(
                "SELECT head_oid, path, previous_path, status, additions, deletions, patch FROM pr_files
                 WHERE item_id=?1 ORDER BY position",
            )?;
            let mut head = None;
            let files = stmt
                .query_map([id], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        FileDiff {
                            path: r.get(1)?,
                            previous_path: r.get(2)?,
                            status: FileStatus::parse(&r.get::<_, String>(3)?),
                            additions: r.get(4)?,
                            deletions: r.get(5)?,
                            patch: r.get(6)?,
                        },
                    ))
                })?
                .collect::<Result<Vec<_>, _>>()?;
            let files: Vec<FileDiff> = files
                .into_iter()
                .map(|(h, f)| {
                    head = Some(h);
                    f
                })
                .collect();
            Ok(head.map(|h| (h, files)))
        })
        .await
    }

    pub async fn save_pr_files(&self, id: ItemId, head: String, files: Vec<FileDiff>) -> StoreResult<()> {
        self.raw_write(move |c| {
            let tx = c.transaction()?;
            tx.execute("DELETE FROM pr_files WHERE item_id=?1", [id])?;
            for (pos, f) in files.iter().enumerate() {
                tx.execute(
                    "INSERT OR REPLACE INTO pr_files(item_id, head_oid, position, path, previous_path, status,
                        additions, deletions, patch) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)",
                    params![
                        id,
                        head,
                        pos as i64,
                        f.path,
                        f.previous_path,
                        format!("{:?}", f.status).to_lowercase(),
                        f.additions,
                        f.deletions,
                        f.patch
                    ],
                )?;
            }
            tx.commit()?;
            Ok(())
        })
        .await
    }

    pub async fn head_oid(&self, id: ItemId) -> StoreResult<Option<String>> {
        self.read(move |c| {
            Ok(c.query_row("SELECT head_oid FROM pr_meta WHERE item_id=?1", [id], |r| r.get(0)).optional()?)
        })
        .await
    }

    pub async fn detail_stale(&self, id: ItemId) -> StoreResult<bool> {
        self.read(move |c| {
            let (synced, updated): (Option<i64>, i64) =
                c.query_row("SELECT detail_synced_at, updated_at FROM items WHERE id=?1", [id], |r| {
                    Ok((r.get(0)?, r.get(1)?))
                })?;
            Ok(synced.is_none_or(|s| s < updated))
        })
        .await
    }
}
