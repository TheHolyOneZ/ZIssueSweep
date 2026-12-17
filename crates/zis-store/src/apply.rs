use std::collections::BTreeSet;

use rusqlite::{OptionalExtension, params};
use zis_model::{
    AccountId, Actor, Change, ChangeKind, ChangeReason, ItemId, ItemKind, ItemRef, ItemState, RepoId,
    remote::{RemoteComment, RemoteItem, RemoteRef, RemoteReview},
};

use crate::{
    MeSet, Store, StoreResult, WriteCtx, bool_i, involves, markdown_to_text, mentions, reply_marker,
    upsert_label, upsert_milestone,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ApplyMode {
    Import { cutoff: i64 },
    Incremental,
    Quiet,
    Targeted,
}

impl ApplyMode {
    fn emits(self) -> bool {
        matches!(self, ApplyMode::Incremental | ApplyMode::Targeted)
    }
}

type PrRow = (ItemId, i64, Option<String>, i64, String, i64, String, i64);

#[derive(Debug, Clone)]
pub struct PrStatusRow {
    pub host: String,
    pub node_id: String,
    pub updated_at: i64,
    pub state: ItemState,
    pub draft: bool,
    pub head_oid: String,
    pub mergeable: String,
    pub merge_state: String,
    pub review_decision: Option<String>,
    pub checks: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct ApplyReport {
    pub touched: Vec<ItemId>,
    pub new_items: i64,
    pub new_comments: i64,
    pub max_updated: Option<i64>,
}

struct Old {
    id: ItemId,
    state: String,
    title: String,
    comment_count: i64,
    involves: i64,
    labels: BTreeSet<String>,
    assignees: BTreeSet<String>,
    checks: Option<String>,
    review_decision: Option<String>,
    significant_at: i64,
    body_len: usize,
    reviews: BTreeSet<String>,
}

pub fn upsert_user(ctx: &WriteCtx<'_>, host: &str, actor: &Actor) -> StoreResult<()> {
    ctx.tx.execute(
        "INSERT INTO users(host, login, avatar_url) VALUES(?1, ?2, ?3)
         ON CONFLICT(host, login) DO UPDATE SET avatar_url = CASE WHEN excluded.avatar_url != ''
            THEN excluded.avatar_url ELSE users.avatar_url END",
        params![host, actor.login, actor.avatar_url],
    )?;
    Ok(())
}

fn load_old(ctx: &WriteCtx<'_>, host: &str, node_id: &str) -> StoreResult<Option<Old>> {
    let base = ctx
        .tx
        .query_row(
            "SELECT i.id, i.state, i.title, i.comment_count, i.involves, p.checks_state, p.review_decision,
                    i.significant_at, length(i.body)
             FROM items i LEFT JOIN pr_meta p ON p.item_id = i.id WHERE i.host=?1 AND i.node_id=?2",
            params![host, node_id],
            |r| {
                Ok(Old {
                    id: r.get(0)?,
                    state: r.get(1)?,
                    title: r.get(2)?,
                    comment_count: r.get(3)?,
                    involves: r.get(4)?,
                    checks: r.get(5)?,
                    review_decision: r.get(6)?,
                    significant_at: r.get(7)?,
                    body_len: r.get::<_, i64>(8)? as usize,
                    labels: BTreeSet::new(),
                    assignees: BTreeSet::new(),
                    reviews: BTreeSet::new(),
                })
            },
        )
        .optional()?;
    let Some(mut old) = base else { return Ok(None) };
    {
        let mut stmt = ctx.tx.prepare_cached(
            "SELECT lower(l.name) FROM item_labels il JOIN labels l ON l.id = il.label_id WHERE il.item_id=?1",
        )?;
        old.labels = stmt.query_map([old.id], |r| r.get(0))?.collect::<Result<_, _>>()?;
    }
    {
        let mut stmt = ctx.tx.prepare_cached("SELECT lower(login) FROM item_assignees WHERE item_id=?1")?;
        old.assignees = stmt.query_map([old.id], |r| r.get(0))?.collect::<Result<_, _>>()?;
    }
    {
        let mut stmt = ctx.tx.prepare_cached("SELECT node_id FROM pr_reviews WHERE item_id=?1")?;
        old.reviews = stmt.query_map([old.id], |r| r.get(0))?.collect::<Result<_, _>>()?;
    }
    Ok(Some(old))
}

fn ref_json(r: &RemoteRef, id: Option<ItemId>) -> String {
    serde_json::to_string(&ItemRef {
        id,
        kind: r.kind,
        repo_full_name: r.repo_full_name.clone(),
        number: r.number,
        title: r.title.clone(),
        state: r.state,
        url: r.url.clone(),
    })
    .unwrap_or_default()
}

pub fn upsert_comment(ctx: &WriteCtx<'_>, host: &str, item_id: ItemId, c: &RemoteComment) -> StoreResult<()> {
    if let Some(a) = &c.author {
        upsert_user(ctx, host, a)?;
    }
    ctx.tx.execute(
        "INSERT INTO comments(item_id, node_id, url, author, author_association, body, body_html, created_at,
             updated_at, edited, minimized, reply_to, viewer_can_update, viewer_can_delete, viewer_did_author, local_state)
         VALUES(?1,?2,?3,?4,?5,?6,COALESCE(?7,''),?8,?9,?10,?11,?12,?13,?14,?15,0)
         ON CONFLICT(item_id, node_id) DO UPDATE SET url=excluded.url, body=excluded.body,
             body_html=CASE WHEN ?7 IS NOT NULL THEN excluded.body_html ELSE comments.body_html END,
             updated_at=excluded.updated_at, edited=excluded.edited, minimized=excluded.minimized,
             reply_to=excluded.reply_to, viewer_can_update=excluded.viewer_can_update,
             viewer_can_delete=excluded.viewer_can_delete, viewer_did_author=excluded.viewer_did_author, local_state=0",
        params![
            item_id,
            c.node_id,
            c.url,
            c.author.as_ref().map(|a| a.login.clone()),
            c.author_association,
            c.body,
            c.body_html,
            c.created_at,
            c.updated_at,
            c.edited,
            c.minimized,
            reply_marker(&c.body),
            c.viewer_can_update,
            c.viewer_can_delete,
            c.viewer_did_author
        ],
    )?;
    if let Some(reactions) = &c.reactions {
        replace_reactions(ctx, &c.node_id, reactions)?;
    }
    Ok(())
}

pub fn replace_reactions(
    ctx: &WriteCtx<'_>,
    subject: &str,
    groups: &[zis_model::ReactionGroup],
) -> StoreResult<()> {
    ctx.tx.execute("DELETE FROM reactions WHERE subject_node=?1", [subject])?;
    for g in groups.iter().filter(|g| g.count > 0) {
        ctx.tx.execute(
            "INSERT INTO reactions(subject_node, content, count, viewer_reacted) VALUES(?1,?2,?3,?4)",
            params![subject, g.content.graphql(), g.count, g.viewer_has_reacted],
        )?;
    }
    Ok(())
}

pub fn upsert_review(ctx: &WriteCtx<'_>, host: &str, item_id: ItemId, r: &RemoteReview) -> StoreResult<()> {
    if let Some(a) = &r.author {
        upsert_user(ctx, host, a)?;
    }
    ctx.tx.execute(
        "INSERT INTO pr_reviews(item_id, node_id, author, state, body, body_html, submitted_at, url)
         VALUES(?1,?2,?3,?4,?5,?6,?7,?8)
         ON CONFLICT(item_id, node_id) DO UPDATE SET state=excluded.state,
            body=CASE WHEN excluded.body != '' THEN excluded.body ELSE pr_reviews.body END,
            body_html=CASE WHEN excluded.body_html != '' THEN excluded.body_html ELSE pr_reviews.body_html END,
            submitted_at=excluded.submitted_at, url=CASE WHEN excluded.url != '' THEN excluded.url ELSE pr_reviews.url END",
        params![
            item_id,
            r.node_id,
            r.author.as_ref().map(|a| a.login.clone()),
            r.state,
            r.body,
            r.body_html,
            r.submitted_at,
            r.url
        ],
    )?;
    Ok(())
}

pub fn refresh_fts(ctx: &WriteCtx<'_>, id: ItemId) -> StoreResult<()> {
    let (title, body): (String, String) =
        ctx.tx.query_row("SELECT title, body_text FROM items WHERE id=?1", [id], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })?;
    let mut comments = String::new();
    {
        let mut stmt =
            ctx.tx.prepare_cached("SELECT body FROM comments WHERE item_id=?1 ORDER BY created_at")?;
        let rows = stmt.query_map([id], |r| r.get::<_, String>(0))?;
        for row in rows {
            if comments.len() > 256 * 1024 {
                break;
            }
            comments.push_str(&markdown_to_text(&row?));
            comments.push('\n');
        }
    }
    if let Some(note) = ctx
        .tx
        .query_row("SELECT note FROM plans WHERE item_id=?1 AND note != ''", [id], |r| r.get::<_, String>(0))
        .optional()?
    {
        comments.push_str(&markdown_to_text(&note));
    }
    ctx.tx.execute("DELETE FROM items_fts WHERE rowid=?1", [id])?;
    ctx.tx.execute(
        "INSERT INTO items_fts(rowid, title, body, comments) VALUES(?1,?2,?3,?4)",
        params![id, title, body, comments],
    )?;
    Ok(())
}

pub fn recompute_unread(ctx: &WriteCtx<'_>, ids: &[ItemId]) -> StoreResult<()> {
    ctx.tx.execute(
        "UPDATE items SET unread_kind = CASE
            WHEN seen_at IS NULL THEN 1
            WHEN comment_count > COALESCE(seen_comment_count, 0) THEN 2
            WHEN significant_at > COALESCE(seen_updated_at, seen_at) THEN 3
            ELSE 0 END
         WHERE id IN rarray(?1)",
        [crate::id_array(ids)],
    )?;
    Ok(())
}

pub fn mark_seen_row(ctx: &WriteCtx<'_>, id: ItemId) -> StoreResult<()> {
    ctx.tx.execute(
        "UPDATE items SET seen_at=?2, seen_updated_at=significant_at, seen_comment_count=comment_count, unread_kind=0
         WHERE id=?1",
        params![id, ctx.now],
    )?;
    Ok(())
}

fn compute_involves(
    me: &MeSet,
    host: &str,
    item: &RemoteItem,
    old: Option<&Old>,
    comments_by_me: bool,
    others_mention: bool,
) -> i64 {
    let mut bits = 0;
    let is_me = |login: &str| me.is_me(host, login);
    if item.author.as_ref().is_some_and(|a| is_me(&a.login)) || item.viewer_did_author {
        bits |= involves::AUTHOR;
    }
    if item.assignees.iter().any(|a| is_me(&a.login)) {
        bits |= involves::ASSIGNED;
    }
    let body_mentions = me.for_host(host).iter().any(|l| mentions(&item.body, l));
    if body_mentions || others_mention || old.is_some_and(|o| o.involves & involves::MENTIONED != 0) {
        bits |= involves::MENTIONED;
    }
    if let Some(pr) = &item.pr {
        if pr.review_requests.iter().any(|r| !r.is_team && is_me(&r.reviewer)) {
            bits |= involves::REVIEW_REQUESTED;
        }
        let has_team = pr.review_requests.iter().any(|r| r.is_team);
        if has_team && old.is_some_and(|o| o.involves & involves::TEAM_REVIEW_REQUESTED != 0) {
            bits |= involves::TEAM_REVIEW_REQUESTED;
        }
        if pr.latest_reviews.iter().any(|r| r.author.as_ref().is_some_and(|a| is_me(&a.login))) {
            bits |= involves::REVIEWED;
        }
    }
    if old.is_some_and(|o| o.involves & involves::TEAM_MENTIONED != 0) {
        bits |= involves::TEAM_MENTIONED;
    }
    if comments_by_me {
        bits |= involves::COMMENTED;
    }
    if let Some(o) = old {
        bits |= o.involves & (involves::PARTICIPATING | involves::FOLLOWING);
    }
    bits
}

#[allow(clippy::too_many_arguments)]
fn apply_one(
    ctx: &mut WriteCtx<'_>,
    host: &str,
    repo_id: RepoId,
    repo_full: &str,
    item: &RemoteItem,
    mode: ApplyMode,
    report: &mut ApplyReport,
) -> StoreResult<()> {
    let me = ctx.me.clone();
    let is_me = |login: &str| me.is_me(host, login);
    let old = load_old(ctx, host, &item.node_id)?;

    if let Some(a) = &item.author {
        upsert_user(ctx, host, a)?;
    }
    for a in &item.assignees {
        upsert_user(ctx, host, a)?;
    }

    let milestone_id = match &item.milestone {
        Some(m) => Some(upsert_milestone(ctx, repo_id, m)?),
        None => None,
    };

    let last_comment = item.last_comments.iter().max_by_key(|c| c.created_at);
    let last_review = item.pr.as_ref().and_then(|p| p.latest_reviews.iter().max_by_key(|r| r.submitted_at));
    let (last_actor, last_activity_at) = {
        let mut actor = item.author.as_ref().map(|a| a.login.clone());
        let mut at = item.created_at;
        if let Some(c) = last_comment
            && c.created_at >= at
        {
            actor = c.author.as_ref().map(|a| a.login.clone());
            at = c.created_at;
        }
        if let Some(r) = last_review
            && r.submitted_at >= at
        {
            actor = r.author.as_ref().map(|a| a.login.clone());
            at = r.submitted_at;
        }
        (actor, at)
    };
    let last_actor_is_me = last_actor.as_deref().is_some_and(is_me);
    let body_text = markdown_to_text(&item.body);
    let comments_by_me =
        item.last_comments.iter().any(|c| c.author.as_ref().is_some_and(|a| is_me(&a.login)));
    let others_mention = item.last_comments.iter().any(|c| {
        c.author.as_ref().is_none_or(|a| !is_me(&a.login))
            && me.for_host(host).iter().any(|l| mentions(&c.body, l))
    });
    let inv = compute_involves(&me, host, item, old.as_ref(), comments_by_me, others_mention);

    let new_labels: BTreeSet<String> = item.labels.iter().map(|l| l.name.to_lowercase()).collect();
    let new_assignees: BTreeSet<String> = item.assignees.iter().map(|a| a.login.to_lowercase()).collect();
    let state = item.state.as_str();

    let significant = match &old {
        None => true,
        Some(o) => {
            (item.comment_count > o.comment_count && !last_actor_is_me)
                || o.state != state
                || o.title != item.title
                || o.labels != new_labels
                || o.assignees != new_assignees
                || o.body_len != item.body.len()
                || item.pr.as_ref().is_some_and(|p| p.review_decision != o.review_decision)
        }
    };
    let significant_at = match &old {
        Some(o) if !significant => o.significant_at,
        _ => item.updated_at,
    };

    ctx.tx.execute(
        "DELETE FROM items WHERE repo_id=?1 AND number=?2 AND node_id != ?3",
        params![repo_id, item.number, item.node_id],
    )?;
    let id: ItemId = ctx.tx.query_row(
        "INSERT INTO items(host, node_id, repo_id, kind, number, title, body, body_html, body_text, state, state_reason,
            author_login, author_association, created_at, updated_at, closed_at, locked, milestone_id, issue_type,
            parent_node_id, parent_ref, sub_total, sub_completed, comment_count, reaction_count, last_comment_at,
            last_comment_text, last_actor, last_activity_at, viewer_can_update, viewer_did_author, involves,
            last_actor_is_me, significant_at, first_seen_at, synced_at, viewer_can_close, viewer_can_reopen)
         VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25,?26,?27,
            ?28,?29,?30,?31,?32,?33,?34,?35,?35,?36,?37)
         ON CONFLICT(host, node_id) DO UPDATE SET repo_id=excluded.repo_id, kind=excluded.kind,
            number=excluded.number, title=excluded.title, body=excluded.body,
            body_html=COALESCE(excluded.body_html, items.body_html), body_text=excluded.body_text,
            state=excluded.state, state_reason=excluded.state_reason, author_login=excluded.author_login,
            author_association=excluded.author_association, created_at=excluded.created_at,
            updated_at=excluded.updated_at, closed_at=excluded.closed_at, locked=excluded.locked,
            milestone_id=excluded.milestone_id, issue_type=excluded.issue_type,
            parent_node_id=excluded.parent_node_id, parent_ref=excluded.parent_ref, sub_total=excluded.sub_total,
            sub_completed=excluded.sub_completed, comment_count=excluded.comment_count,
            reaction_count=excluded.reaction_count,
            last_comment_at=COALESCE(excluded.last_comment_at, items.last_comment_at),
            last_comment_text=COALESCE(excluded.last_comment_text, items.last_comment_text),
            last_actor=excluded.last_actor, last_activity_at=excluded.last_activity_at,
            viewer_can_update=excluded.viewer_can_update, viewer_did_author=excluded.viewer_did_author,
            involves=excluded.involves, last_actor_is_me=excluded.last_actor_is_me,
            significant_at=excluded.significant_at, synced_at=excluded.synced_at, deleted_at=NULL,
            viewer_can_close=excluded.viewer_can_close, viewer_can_reopen=excluded.viewer_can_reopen
         RETURNING id",
        params![
            host,
            item.node_id,
            repo_id,
            item.kind.as_str(),
            item.number,
            item.title,
            item.body,
            item.body_html,
            body_text,
            state,
            item.state_reason.map(|r| r.as_str()),
            item.author.as_ref().map(|a| a.login.clone()),
            item.author_association,
            item.created_at,
            item.updated_at,
            item.closed_at,
            item.locked,
            milestone_id,
            item.issue_type.as_ref().and_then(|t| serde_json::to_string(t).ok()),
            item.parent.as_ref().map(|p| p.node_id.clone()),
            item.parent.as_ref().map(|p| ref_json(p, None)),
            item.sub_total,
            item.sub_completed,
            item.comment_count,
            item.reaction_count,
            last_comment.map(|c| c.created_at),
            last_comment.map(|c| crate::snippet(&markdown_to_text(&c.body), 600)),
            last_actor,
            last_activity_at,
            item.viewer_can_update,
            item.viewer_did_author,
            inv,
            bool_i(last_actor_is_me),
            significant_at,
            ctx.now,
            item.viewer_can_close,
            item.viewer_can_reopen
        ],
        |r| r.get(0),
    )?;

    ctx.tx.execute("DELETE FROM item_labels WHERE item_id=?1", [id])?;
    for l in &item.labels {
        let label_id = upsert_label(ctx, repo_id, l)?;
        ctx.tx.execute(
            "INSERT OR IGNORE INTO item_labels(item_id, label_id) VALUES(?1,?2)",
            params![id, label_id],
        )?;
    }
    ctx.tx.execute("DELETE FROM item_assignees WHERE item_id=?1", [id])?;
    for a in &item.assignees {
        ctx.tx.execute(
            "INSERT OR IGNORE INTO item_assignees(item_id, login) VALUES(?1,?2)",
            params![id, a.login],
        )?;
    }
    for c in &item.last_comments {
        upsert_comment(ctx, host, id, c)?;
    }
    if let Some(pr) = &item.pr {
        ctx.tx.execute(
            "INSERT INTO pr_meta(item_id, is_draft, base_ref, head_ref, head_oid, merged_at, mergeable, merge_state,
                review_decision, checks_state, additions, deletions, changed_files, commits, auto_merge, viewer_can_merge)
             VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)
             ON CONFLICT(item_id) DO UPDATE SET is_draft=excluded.is_draft, base_ref=excluded.base_ref,
                head_ref=excluded.head_ref, head_oid=excluded.head_oid, merged_at=excluded.merged_at,
                mergeable=excluded.mergeable, merge_state=excluded.merge_state,
                review_decision=excluded.review_decision, checks_state=excluded.checks_state,
                additions=excluded.additions, deletions=excluded.deletions, changed_files=excluded.changed_files,
                commits=excluded.commits, auto_merge=excluded.auto_merge, viewer_can_merge=excluded.viewer_can_merge",
            params![
                id,
                pr.draft,
                pr.base_ref,
                pr.head_ref,
                pr.head_oid,
                pr.merged_at,
                zis_model::Mergeable::parse(&pr.mergeable).as_str(),
                pr.merge_state,
                pr.review_decision.as_deref().and_then(zis_model::ReviewDecision::parse).map(|d| d.as_str()),
                pr.checks_state.as_deref().and_then(zis_model::ChecksState::parse).map(|c| c.as_str()),
                pr.additions,
                pr.deletions,
                pr.changed_files,
                pr.commits,
                pr.auto_merge,
                pr.viewer_can_merge
            ],
        )?;
        ctx.tx.execute("DELETE FROM pr_review_requests WHERE item_id=?1", [id])?;
        for r in &pr.review_requests {
            ctx.tx.execute(
                "INSERT OR IGNORE INTO pr_review_requests(item_id, reviewer, is_team) VALUES(?1,?2,?3)",
                params![id, r.reviewer, r.is_team],
            )?;
        }
        for r in &pr.latest_reviews {
            upsert_review(ctx, host, id, r)?;
        }
    }

    let is_new = old.is_none();
    let text_changed = is_new
        || old.as_ref().is_some_and(|o| o.title != item.title || o.body_len != item.body.len())
        || !item.last_comments.is_empty();
    if text_changed {
        refresh_fts(ctx, id)?;
    }

    let my_reply_came_in =
        last_actor_is_me && old.as_ref().is_some_and(|o| item.comment_count > o.comment_count);
    let auto_seen = match mode {
        ApplyMode::Quiet => is_new,
        ApplyMode::Import { cutoff } => is_new && item.updated_at < cutoff,
        _ => false,
    } || (last_actor_is_me && significant)
        || my_reply_came_in;
    if auto_seen {
        mark_seen_row(ctx, id)?;
    } else {
        recompute_unread(ctx, &[id])?;
    }

    if is_new {
        report.new_items += 1;
    }
    report.max_updated = Some(report.max_updated.map_or(item.updated_at, |m| m.max(item.updated_at)));

    if mode.emits() {
        let base =
            |kind: ChangeKind, actor: Option<String>, at: i64, mentions_me: bool, detail: Option<String>| {
                Change {
                    kind,
                    item_id: id,
                    item_kind: item.kind,
                    repo_id,
                    repo_full_name: repo_full.to_string(),
                    number: item.number,
                    title: item.title.clone(),
                    actor,
                    at,
                    mentions_me,
                    detail,
                }
            };
        let mut changes = Vec::new();
        match &old {
            None => {
                let by_me = item.author.as_ref().is_some_and(|a| is_me(&a.login));
                if item.state == ItemState::Open && !by_me {
                    changes.push(base(
                        ChangeKind::NewItem,
                        item.author.as_ref().map(|a| a.login.clone()),
                        item.created_at,
                        inv & involves::MENTIONED != 0,
                        None,
                    ));
                }
            }
            Some(o) => {
                if item.comment_count > o.comment_count
                    && let Some(c) = last_comment
                    && c.author.as_ref().is_none_or(|a| !is_me(&a.login))
                {
                    report.new_comments += item.comment_count - o.comment_count;
                    let mentions_me = me.for_host(host).iter().any(|l| mentions(&c.body, l));
                    changes.push(base(
                        ChangeKind::NewComment,
                        c.author.as_ref().map(|a| a.login.clone()),
                        c.created_at,
                        mentions_me,
                        Some(crate::snippet(&markdown_to_text(&c.body), 160)),
                    ));
                }
                if o.state != state {
                    let kind = match item.state {
                        ItemState::Open => ChangeKind::Reopened,
                        ItemState::Merged => ChangeKind::Merged,
                        ItemState::Closed => ChangeKind::Closed,
                    };
                    changes.push(base(kind, None, item.closed_at.unwrap_or(item.updated_at), false, None));
                }
                if o.involves & involves::ASSIGNED == 0 && inv & involves::ASSIGNED != 0 {
                    changes.push(base(ChangeKind::Assigned, None, item.updated_at, false, None));
                }
                if o.involves & involves::REVIEW_REQUESTED == 0 && inv & involves::REVIEW_REQUESTED != 0 {
                    changes.push(base(ChangeKind::ReviewRequested, None, item.updated_at, true, None));
                }
                let added: Vec<&String> = new_labels.difference(&o.labels).collect();
                if !added.is_empty() && !last_actor_is_me {
                    let names: Vec<String> = item
                        .labels
                        .iter()
                        .filter(|l| added.contains(&&l.name.to_lowercase()))
                        .map(|l| l.name.clone())
                        .collect();
                    changes.push(base(
                        ChangeKind::Labeled,
                        None,
                        item.updated_at,
                        false,
                        Some(names.join(", ")),
                    ));
                }
                if let Some(pr) = &item.pr {
                    let now_failing = pr.checks_state.as_deref().and_then(zis_model::ChecksState::parse)
                        == Some(zis_model::ChecksState::Failure);
                    let was_failing = o.checks.as_deref() == Some("failure");
                    if now_failing && !was_failing && inv & (involves::AUTHOR | involves::ASSIGNED) != 0 {
                        changes.push(base(ChangeKind::ChecksFailed, None, item.updated_at, false, None));
                    }
                    for r in &pr.latest_reviews {
                        let by_me = r.author.as_ref().is_some_and(|a| is_me(&a.login));
                        if !by_me && !o.reviews.contains(&r.node_id) && inv & involves::AUTHOR != 0 {
                            changes.push(base(
                                ChangeKind::ReviewSubmitted,
                                r.author.as_ref().map(|a| a.login.clone()),
                                r.submitted_at,
                                false,
                                Some(r.state.to_lowercase()),
                            ));
                        }
                    }
                }
            }
        }
        for c in changes {
            log_change(ctx, &c)?;
            ctx.change(c);
        }
    }

    ctx.touch(id);
    report.touched.push(id);
    Ok(())
}

pub fn log_change(ctx: &WriteCtx<'_>, c: &Change) -> StoreResult<()> {
    ctx.tx.execute(
        "INSERT INTO change_log(at, item_id, kind, actor, mentions_me, detail) VALUES(?1,?2,?3,?4,?5,?6)",
        params![
            c.at.max(ctx.now - 86_400_000 * 365),
            c.item_id,
            c.kind.as_str(),
            c.actor,
            c.mentions_me,
            c.detail
        ],
    )?;
    Ok(())
}

impl Store {
    pub async fn apply_items(
        &self,
        account: AccountId,
        epoch: u64,
        repo_id: RepoId,
        items: Vec<RemoteItem>,
        mode: ApplyMode,
    ) -> StoreResult<ApplyReport> {
        if items.is_empty() {
            return Ok(ApplyReport::default());
        }
        self.write(ChangeReason::Sync, move |ctx| {
            ctx.guard(account, epoch)?;
            let (host, full): (String, String) = ctx.tx.query_row(
                "SELECT host, owner || '/' || name FROM repos WHERE id=?1",
                [repo_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )?;
            let mut report = ApplyReport::default();
            for item in &items {
                apply_one(ctx, &host, repo_id, &full, item, mode, &mut report)?;
            }
            Ok(report)
        })
        .await
    }

    pub async fn mark_deleted(&self, ids: Vec<ItemId>) -> StoreResult<()> {
        if ids.is_empty() {
            return Ok(());
        }
        self.write(ChangeReason::Sync, move |ctx| {
            ctx.tx.execute(
                "UPDATE items SET deleted_at=?2 WHERE id IN rarray(?1)",
                params![crate::id_array(&ids), ctx.now],
            )?;
            ctx.tx.execute(
                "DELETE FROM items WHERE deleted_at IS NOT NULL AND deleted_at < ?1",
                [ctx.now - 30 * 86_400_000],
            )?;
            for id in &ids {
                ctx.remove(*id);
            }
            Ok(())
        })
        .await
    }

    pub async fn item_nodes(
        &self,
        ids: Vec<ItemId>,
    ) -> StoreResult<Vec<(ItemId, String, String, RepoId, ItemKind, i64)>> {
        self.read(move |c| {
            let mut stmt = c.prepare(
                "SELECT id, host, node_id, repo_id, kind, number FROM items WHERE id IN rarray(?1)",
            )?;
            let rows = stmt
                .query_map([crate::id_array(&ids)], |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        ItemKind::parse(&r.get::<_, String>(4)?),
                        r.get(5)?,
                    ))
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
        .await
    }

    pub async fn hot_prs(
        &self,
        account: AccountId,
        limit: i64,
    ) -> StoreResult<Vec<(ItemId, String, RepoId)>> {
        self.read(move |c| {
            let mut stmt = c.prepare(&format!(
                "SELECT i.id, i.node_id, i.repo_id FROM items i JOIN repos r ON r.id = i.repo_id
                 WHERE r.sync_account_id = ?1 AND i.kind = 'pr' AND i.state = 'open' AND i.deleted_at IS NULL
                   AND ((i.involves & {}) != 0 OR r.pinned = 1)
                 ORDER BY i.updated_at DESC LIMIT ?2",
                involves::AUTHOR | involves::ASSIGNED | involves::REVIEW_REQUESTED
            ))?;
            let rows = stmt
                .query_map(params![account, limit], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
        .await
    }

    pub async fn prefetch_candidates(&self, account: AccountId, limit: i64) -> StoreResult<Vec<ItemId>> {
        self.read(move |c| {
            let mut stmt = c.prepare(
                "SELECT i.id FROM items i JOIN repos r ON r.id = i.repo_id
                 WHERE r.sync_account_id = ?1 AND i.deleted_at IS NULL AND i.unread_kind IN (1,2)
                   AND (i.detail_synced_at IS NULL OR i.detail_synced_at < i.updated_at)
                 ORDER BY i.updated_at DESC LIMIT ?2",
            )?;
            let rows =
                stmt.query_map(params![account, limit], |r| r.get(0))?.collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
        .await
    }

    pub async fn set_involves_bits(&self, ids: Vec<ItemId>, bits: i64) -> StoreResult<()> {
        self.write(ChangeReason::Sync, move |ctx| {
            ctx.tx.execute(
                "UPDATE items SET involves = involves | ?2 WHERE id IN rarray(?1)",
                params![crate::id_array(&ids), bits],
            )?;
            ctx.touch_many(&ids);
            Ok(())
        })
        .await
    }

    pub async fn apply_pr_status(
        &self,
        account: AccountId,
        epoch: u64,
        rows: Vec<PrStatusRow>,
    ) -> StoreResult<Vec<ItemId>> {
        self.write(ChangeReason::Sync, move |ctx| {
            ctx.guard(account, epoch)?;
            let mut stale = Vec::new();
            for row in &rows {
                let found: Option<PrRow> = ctx
                    .tx
                    .query_row(
                        "SELECT i.id, i.updated_at, p.checks_state, i.involves, r.owner || '/' || r.name, i.repo_id,
                                i.title, i.number
                         FROM items i JOIN pr_meta p ON p.item_id = i.id JOIN repos r ON r.id = i.repo_id
                         WHERE i.host=?1 AND i.node_id=?2",
                        params![row.host, row.node_id],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?)),
                    )
                    .optional()?;
                let Some((id, updated, old_checks, inv, full, repo_id, title, number)) = found else { continue };
                if row.updated_at > updated || row.state.as_str() != "open" {
                    stale.push(id);
                }
                let checks = row.checks.as_deref().and_then(zis_model::ChecksState::parse).map(|c| c.as_str());
                ctx.tx.execute(
                    "UPDATE pr_meta SET is_draft=?2, head_oid=?3, mergeable=?4, merge_state=?5, review_decision=?6,
                        checks_state=?7 WHERE item_id=?1",
                    params![
                        id,
                        row.draft,
                        row.head_oid,
                        zis_model::Mergeable::parse(&row.mergeable).as_str(),
                        row.merge_state,
                        row.review_decision.as_deref().and_then(zis_model::ReviewDecision::parse).map(|d| d.as_str()),
                        checks
                    ],
                )?;
                if checks == Some("failure")
                    && old_checks.as_deref() != Some("failure")
                    && inv & (involves::AUTHOR | involves::ASSIGNED) != 0
                {
                    let c = Change {
                        kind: ChangeKind::ChecksFailed,
                        item_id: id,
                        item_kind: ItemKind::Pr,
                        repo_id,
                        repo_full_name: full,
                        number,
                        title,
                        actor: None,
                        at: ctx.now,
                        mentions_me: false,
                        detail: None,
                    };
                    log_change(ctx, &c)?;
                    ctx.change(c);
                }
                ctx.touch(id);
            }
            Ok(stale)
        })
        .await
    }

    pub async fn find_item(
        &self,
        host: String,
        repo_full: String,
        number: i64,
    ) -> StoreResult<Option<ItemId>> {
        self.read(move |c| {
            Ok(c.query_row(
                "SELECT i.id FROM items i JOIN repos r ON r.id = i.repo_id
                 WHERE i.host=?1 AND lower(r.owner || '/' || r.name)=lower(?2) AND i.number=?3",
                params![host, repo_full, number],
                |r| r.get(0),
            )
            .optional()?)
        })
        .await
    }

    pub async fn find_node(&self, host: String, node: String) -> StoreResult<Option<ItemId>> {
        self.read(move |c| {
            Ok(c.query_row("SELECT id FROM items WHERE host=?1 AND node_id=?2", params![host, node], |r| {
                r.get(0)
            })
            .optional()?)
        })
        .await
    }

    pub async fn repo_for_node(&self, host: String, node: String) -> StoreResult<Option<RepoId>> {
        self.read(move |c| {
            Ok(c.query_row("SELECT id FROM repos WHERE host=?1 AND node_id=?2", params![host, node], |r| {
                r.get(0)
            })
            .optional()?)
        })
        .await
    }

    pub async fn wake_snoozes(&self) -> StoreResult<Vec<ItemId>> {
        self.write(ChangeReason::Local, move |ctx| {
            let mut stmt = ctx
                .tx
                .prepare("SELECT id FROM items WHERE snoozed_until IS NOT NULL AND snoozed_until <= ?1")?;
            let ids: Vec<ItemId> = stmt.query_map([ctx.now], |r| r.get(0))?.collect::<Result<_, _>>()?;
            drop(stmt);
            if !ids.is_empty() {
                ctx.tx.execute(
                    "UPDATE items SET snoozed_until=NULL, seen_at=NULL, unread_kind=1 WHERE id IN rarray(?1)",
                    [crate::id_array(&ids)],
                )?;
                ctx.touch_many(&ids);
            }
            Ok(ids)
        })
        .await
    }
}
