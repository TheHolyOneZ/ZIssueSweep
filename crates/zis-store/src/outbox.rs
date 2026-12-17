use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use zis_model::{AccountId, Action, ActionReceipt, ChangeReason, ItemId, OpKind, OpState, OpStatus};

use crate::{
    Domain, Store, StoreError, StoreResult, TriageRow, WriteCtx, id_array, mark_read_rows, mark_unread_rows,
    restore_triage, snapshot_triage, snooze_rows,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "t")]
pub enum Inverse {
    None,
    Triage { rows: Vec<TriageRow> },
    State { rows: Vec<StateRow> },
    Labels { rows: Vec<(ItemId, Vec<i64>)> },
    Assignees { rows: Vec<(ItemId, Vec<String>)> },
    RemoveComment { item: ItemId, node: String, comment_count: i64 },
    CommentBody { item: ItemId, node: String, body: String, html: String },
    RestoreComment { item: ItemId, node: String },
    Reaction { item: ItemId, subject: String, content: String, before: Option<(i64, bool)> },
    ItemText { item: ItemId, title: String, body: String, html: Option<String> },
    Milestone { rows: Vec<(ItemId, Option<i64>)> },
    IssueType { rows: Vec<(ItemId, Option<String>)> },
    Plan { rows: Vec<(ItemId, Option<crate::PlanSnap>)>, triage: Vec<TriageRow> },
    Draft { item: ItemId, draft: bool },
}

#[derive(Debug, Clone)]
pub struct OpRow {
    pub id: String,
    pub group_id: String,
    pub account_id: Option<AccountId>,
    pub item_id: Option<ItemId>,
    pub kind: OpKind,
    pub action: Action,
    pub state: OpState,
    pub undo_until: i64,
    pub attempts: i64,
    pub created_at: i64,
    pub last_error: Option<String>,
}

fn kind_str(k: OpKind) -> String {
    serde_json::to_value(k).ok().and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default()
}

fn parse_kind(s: &str) -> Option<OpKind> {
    serde_json::from_value(serde_json::Value::String(s.to_string())).ok()
}

fn parse_state(s: &str) -> OpState {
    match s {
        "sending" | "verify" => OpState::Sending,
        "done" => OpState::Done,
        "failed" => OpState::Failed,
        "undone" => OpState::Undone,
        _ => OpState::Pending,
    }
}

fn item_ids(action: &Action) -> Vec<ItemId> {
    match action {
        Action::MarkRead { ids }
        | Action::MarkUnread { ids }
        | Action::Snooze { ids, .. }
        | Action::Unsnooze { ids }
        | Action::Labels { ids, .. }
        | Action::Assignees { ids, .. }
        | Action::Close { ids, .. }
        | Action::Reopen { ids }
        | Action::SetMilestone { ids, .. }
        | Action::SetIssueType { ids, .. }
        | Action::PlanDay { ids, .. }
        | Action::PlanRemind { ids, .. }
        | Action::PlanRank { ids } => ids.clone(),
        Action::PlanDays { entries } => entries.iter().map(|e| e.item_id).collect(),
        Action::Comment { item_id, .. }
        | Action::EditComment { item_id, .. }
        | Action::DeleteComment { item_id, .. }
        | Action::React { item_id, .. }
        | Action::EditItem { item_id, .. }
        | Action::Review { item_id, .. }
        | Action::Merge { item_id, .. }
        | Action::ReadyForReview { item_id }
        | Action::RequestReviews { item_id, .. } => vec![*item_id],
        Action::SubIssue { parent_id, child_id, .. } => vec![*parent_id, *child_id],
        Action::MarkQueryRead { .. } => Vec::new(),
    }
}

fn snapshot_labels(ctx: &WriteCtx<'_>, ids: &[ItemId]) -> StoreResult<Vec<(ItemId, Vec<i64>)>> {
    let mut out = Vec::new();
    for id in ids {
        let mut stmt = ctx.tx.prepare_cached("SELECT label_id FROM item_labels WHERE item_id=?1")?;
        let labels = stmt.query_map([id], |r| r.get(0))?.collect::<Result<Vec<i64>, _>>()?;
        out.push((*id, labels));
    }
    Ok(out)
}

fn snapshot_assignees(ctx: &WriteCtx<'_>, ids: &[ItemId]) -> StoreResult<Vec<(ItemId, Vec<String>)>> {
    let mut out = Vec::new();
    for id in ids {
        let mut stmt = ctx.tx.prepare_cached("SELECT login FROM item_assignees WHERE item_id=?1")?;
        let logins = stmt.query_map([id], |r| r.get(0))?.collect::<Result<Vec<String>, _>>()?;
        out.push((*id, logins));
    }
    Ok(out)
}

fn label_id_for(ctx: &WriteCtx<'_>, item: ItemId, name: &str) -> StoreResult<i64> {
    let repo: i64 = ctx.tx.query_row("SELECT repo_id FROM items WHERE id=?1", [item], |r| r.get(0))?;
    let existing: Option<i64> = ctx
        .tx
        .query_row(
            "SELECT id FROM labels WHERE repo_id=?1 AND name=?2 COLLATE NOCASE",
            params![repo, name],
            |r| r.get(0),
        )
        .optional()?;
    match existing {
        Some(id) => Ok(id),
        None => Ok(ctx.tx.query_row(
            "INSERT INTO labels(repo_id, name, color) VALUES(?1, ?2, 'ededed') RETURNING id",
            params![repo, name],
            |r| r.get(0),
        )?),
    }
}

pub fn apply_local(ctx: &mut WriteCtx<'_>, action: &Action) -> StoreResult<(Inverse, Vec<ItemId>)> {
    let ids = item_ids(action);
    let inverse = match action {
        Action::MarkRead { ids } => {
            let rows = snapshot_triage(ctx, ids)?;
            mark_read_rows(ctx, ids)?;
            Inverse::Triage { rows }
        }
        Action::MarkUnread { ids } => {
            let rows = snapshot_triage(ctx, ids)?;
            mark_unread_rows(ctx, ids)?;
            Inverse::Triage { rows }
        }
        Action::MarkQueryRead { .. } => Inverse::None,
        Action::Snooze { ids, until } => {
            let rows = snapshot_triage(ctx, ids)?;
            snooze_rows(ctx, ids, Some(*until))?;
            Inverse::Triage { rows }
        }
        Action::Unsnooze { ids } => {
            let rows = snapshot_triage(ctx, ids)?;
            snooze_rows(ctx, ids, None)?;
            Inverse::Triage { rows }
        }
        Action::PlanDay { ids, day, hide } => {
            let (rows, triage) =
                crate::apply_plan(ctx, crate::PlanAction::Day { ids, day: day.as_deref(), hide: *hide })?;
            Inverse::Plan { rows, triage }
        }
        Action::PlanDays { entries } => {
            let (rows, triage) = crate::apply_plan(ctx, crate::PlanAction::Days { entries })?;
            Inverse::Plan { rows, triage }
        }
        Action::PlanRemind { ids, at } => {
            let (rows, triage) = crate::apply_plan(ctx, crate::PlanAction::Remind { ids, at: *at })?;
            Inverse::Plan { rows, triage }
        }
        Action::PlanRank { ids } => {
            let (rows, triage) = crate::apply_plan(ctx, crate::PlanAction::Rank { ids })?;
            Inverse::Plan { rows, triage }
        }
        Action::Close { ids, reason } => {
            let rows = snapshot_state(ctx, ids)?;
            ctx.tx.execute(
                "UPDATE items SET state='closed', state_reason=?2, closed_at=COALESCE(closed_at, ?3),
                    viewer_can_close=NULL, viewer_can_reopen=NULL
                 WHERE id IN rarray(?1) AND state='open'",
                params![id_array(ids), reason.state_reason().as_str(), ctx.now],
            )?;
            Inverse::State { rows }
        }
        Action::Reopen { ids } => {
            let rows = snapshot_state(ctx, ids)?;
            ctx.tx.execute(
                "UPDATE items SET state='open', state_reason='reopened', closed_at=NULL,
                    viewer_can_close=NULL, viewer_can_reopen=NULL
                 WHERE id IN rarray(?1) AND state='closed'",
                [id_array(ids)],
            )?;
            Inverse::State { rows }
        }
        Action::Labels { ids, add, remove } => {
            let rows = snapshot_labels(ctx, ids)?;
            for id in ids {
                for name in add {
                    let label = label_id_for(ctx, *id, name)?;
                    ctx.tx.execute(
                        "INSERT OR IGNORE INTO item_labels(item_id, label_id) VALUES(?1,?2)",
                        params![id, label],
                    )?;
                }
                for name in remove {
                    ctx.tx.execute(
                        "DELETE FROM item_labels WHERE item_id=?1 AND label_id IN
                            (SELECT id FROM labels WHERE name=?2 COLLATE NOCASE)",
                        params![id, name],
                    )?;
                }
            }
            Inverse::Labels { rows }
        }
        Action::Assignees { ids, add, remove } => {
            let rows = snapshot_assignees(ctx, ids)?;
            for id in ids {
                for login in add {
                    ctx.tx.execute(
                        "INSERT OR IGNORE INTO item_assignees(item_id, login) VALUES(?1,?2)",
                        params![id, login],
                    )?;
                }
                for login in remove {
                    ctx.tx.execute(
                        "DELETE FROM item_assignees WHERE item_id=?1 AND login=?2 COLLATE NOCASE",
                        params![id, login],
                    )?;
                }
            }
            recompute_assigned_bit(ctx, ids)?;
            Inverse::Assignees { rows }
        }
        Action::Comment { item_id, body, reply_to } => {
            let node = format!("pending:{}", uuid::Uuid::new_v4());
            let (host, count): (String, i64) =
                ctx.tx.query_row("SELECT host, comment_count FROM items WHERE id=?1", [item_id], |r| {
                    Ok((r.get(0)?, r.get(1)?))
                })?;
            let me = ctx.me.for_host(&host).first().cloned();
            ctx.tx.execute(
                "INSERT INTO comments(item_id, node_id, author, body, created_at, updated_at, reply_to,
                    viewer_can_update, viewer_can_delete, viewer_did_author, local_state)
                 VALUES(?1,?2,?3,?4,?5,?5,?6,1,1,1,1)",
                params![item_id, node, me, body, ctx.now, reply_to],
            )?;
            ctx.tx.execute(
                "UPDATE items SET comment_count=comment_count+1, last_actor=?2, last_actor_is_me=1,
                    last_activity_at=?3, seen_comment_count=comment_count+1, seen_at=?3, unread_kind=0 WHERE id=?1",
                params![item_id, me, ctx.now],
            )?;
            ctx.touch_detail(*item_id);
            Inverse::RemoveComment { item: *item_id, node, comment_count: count }
        }
        Action::EditComment { item_id, comment_id, body } => {
            let (old_body, old_html): (String, String) = ctx.tx.query_row(
                "SELECT body, body_html FROM comments WHERE item_id=?1 AND node_id=?2",
                params![item_id, comment_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )?;
            ctx.tx.execute(
                "UPDATE comments SET body=?3, body_html='', edited=1, local_state=2 WHERE item_id=?1 AND node_id=?2",
                params![item_id, comment_id, body],
            )?;
            ctx.touch_detail(*item_id);
            Inverse::CommentBody { item: *item_id, node: comment_id.clone(), body: old_body, html: old_html }
        }
        Action::DeleteComment { item_id, comment_id } => {
            ctx.tx.execute(
                "UPDATE comments SET local_state=3 WHERE item_id=?1 AND node_id=?2",
                params![item_id, comment_id],
            )?;
            ctx.touch_detail(*item_id);
            Inverse::RestoreComment { item: *item_id, node: comment_id.clone() }
        }
        Action::React { item_id, subject_id, content, on } => {
            let key = content.graphql();
            let before: Option<(i64, bool)> = ctx
                .tx
                .query_row(
                    "SELECT count, viewer_reacted FROM reactions WHERE subject_node=?1 AND content=?2",
                    params![subject_id, key],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?;
            let (count, reacted) = before.unwrap_or((0, false));
            let next = match (on, reacted) {
                (true, false) => count + 1,
                (false, true) => (count - 1).max(0),
                _ => count,
            };
            ctx.tx.execute(
                "INSERT INTO reactions(subject_node, content, count, viewer_reacted) VALUES(?1,?2,?3,?4)
                 ON CONFLICT(subject_node, content) DO UPDATE SET count=excluded.count,
                    viewer_reacted=excluded.viewer_reacted",
                params![subject_id, key, next, on],
            )?;
            ctx.touch_detail(*item_id);
            Inverse::Reaction { item: *item_id, subject: subject_id.clone(), content: key.into(), before }
        }
        Action::EditItem { item_id, title, body } => {
            let (old_title, old_body, old_html): (String, String, Option<String>) =
                ctx.tx.query_row("SELECT title, body, body_html FROM items WHERE id=?1", [item_id], |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?))
                })?;
            if let Some(t) = title {
                ctx.tx.execute("UPDATE items SET title=?2 WHERE id=?1", params![item_id, t])?;
            }
            if let Some(b) = body {
                ctx.tx.execute(
                    "UPDATE items SET body=?2, body_text=?3, body_html=NULL WHERE id=?1",
                    params![item_id, b, crate::markdown_to_text(b)],
                )?;
            }
            crate::refresh_fts(ctx, *item_id)?;
            ctx.touch_detail(*item_id);
            Inverse::ItemText { item: *item_id, title: old_title, body: old_body, html: old_html }
        }
        Action::SetMilestone { ids, milestone_id } => {
            let mut rows = Vec::new();
            for id in ids {
                let old: Option<i64> =
                    ctx.tx.query_row("SELECT milestone_id FROM items WHERE id=?1", [id], |r| r.get(0))?;
                rows.push((*id, old));
                let new: Option<i64> = match milestone_id {
                    Some(node) => ctx
                        .tx
                        .query_row(
                            "SELECT m.id FROM milestones m JOIN items i ON i.repo_id = m.repo_id
                             WHERE i.id=?1 AND m.node_id=?2",
                            params![id, node],
                            |r| r.get(0),
                        )
                        .optional()?,
                    None => None,
                };
                ctx.tx.execute("UPDATE items SET milestone_id=?2 WHERE id=?1", params![id, new])?;
            }
            Inverse::Milestone { rows }
        }
        Action::SetIssueType { ids, issue_type } => {
            let json = issue_type.as_ref().and_then(|t| serde_json::to_string(t).ok());
            let mut rows = Vec::new();
            for id in ids {
                let old: Option<String> =
                    ctx.tx.query_row("SELECT issue_type FROM items WHERE id=?1", [id], |r| r.get(0))?;
                rows.push((*id, old));
                ctx.tx.execute("UPDATE items SET issue_type=?2 WHERE id=?1", params![id, json])?;
                ctx.touch_detail(*id);
            }
            Inverse::IssueType { rows }
        }
        Action::ReadyForReview { item_id } => {
            ctx.tx.execute("UPDATE pr_meta SET is_draft=0 WHERE item_id=?1", [item_id])?;
            Inverse::Draft { item: *item_id, draft: true }
        }
        Action::Merge { item_id, .. } => {
            let rows = snapshot_state(ctx, &[*item_id])?;
            ctx.tx.execute(
                "UPDATE items SET state='merged', closed_at=?2, viewer_can_close=NULL, viewer_can_reopen=NULL
                 WHERE id=?1 AND state='open'",
                params![item_id, ctx.now],
            )?;
            Inverse::State { rows }
        }
        Action::Review { .. } | Action::RequestReviews { .. } | Action::SubIssue { .. } => Inverse::None,
    };
    ctx.touch_many(&ids);
    Ok((inverse, ids))
}

type StateRow = (ItemId, String, Option<String>, Option<i64>);

fn snapshot_state(ctx: &WriteCtx<'_>, ids: &[ItemId]) -> StoreResult<Vec<StateRow>> {
    let mut stmt =
        ctx.tx.prepare("SELECT id, state, state_reason, closed_at FROM items WHERE id IN rarray(?1)")?;
    let rows = stmt
        .query_map([id_array(ids)], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

fn recompute_assigned_bit(ctx: &WriteCtx<'_>, ids: &[ItemId]) -> StoreResult<()> {
    for id in ids {
        let host: String = ctx.tx.query_row("SELECT host FROM items WHERE id=?1", [id], |r| r.get(0))?;
        let logins = ctx.me.for_host(&host).to_vec();
        let mut stmt = ctx.tx.prepare_cached("SELECT login FROM item_assignees WHERE item_id=?1")?;
        let assigned: Vec<String> = stmt.query_map([id], |r| r.get(0))?.collect::<Result<_, _>>()?;
        let mine = assigned.iter().any(|a| logins.iter().any(|l| l.eq_ignore_ascii_case(a)));
        ctx.tx.execute(
            "UPDATE items SET involves = CASE WHEN ?2 THEN involves | ?3 ELSE involves & ~?3 END WHERE id=?1",
            params![id, mine, crate::involves::ASSIGNED],
        )?;
    }
    Ok(())
}

pub fn revert_local(ctx: &mut WriteCtx<'_>, inverse: &Inverse) -> StoreResult<()> {
    match inverse {
        Inverse::None => {}
        Inverse::Triage { rows } => restore_triage(ctx, rows)?,
        Inverse::Plan { rows, triage } => crate::restore_plans(ctx, rows, triage)?,
        Inverse::State { rows } => {
            for (id, state, reason, closed) in rows {
                ctx.tx.execute(
                    "UPDATE items SET state=?2, state_reason=?3, closed_at=?4, viewer_can_close=NULL,
                        viewer_can_reopen=NULL WHERE id=?1",
                    params![id, state, reason, closed],
                )?;
                ctx.touch(*id);
            }
        }
        Inverse::Labels { rows } => {
            for (id, labels) in rows {
                ctx.tx.execute("DELETE FROM item_labels WHERE item_id=?1", [id])?;
                for l in labels {
                    ctx.tx.execute(
                        "INSERT OR IGNORE INTO item_labels(item_id, label_id) VALUES(?1,?2)",
                        params![id, l],
                    )?;
                }
                ctx.touch(*id);
            }
        }
        Inverse::Assignees { rows } => {
            for (id, logins) in rows {
                ctx.tx.execute("DELETE FROM item_assignees WHERE item_id=?1", [id])?;
                for l in logins {
                    ctx.tx.execute(
                        "INSERT OR IGNORE INTO item_assignees(item_id, login) VALUES(?1,?2)",
                        params![id, l],
                    )?;
                }
                ctx.touch(*id);
            }
            let ids: Vec<ItemId> = rows.iter().map(|r| r.0).collect();
            recompute_assigned_bit(ctx, &ids)?;
        }
        Inverse::RemoveComment { item, node, comment_count } => {
            ctx.tx.execute("DELETE FROM comments WHERE item_id=?1 AND node_id=?2", params![item, node])?;
            ctx.tx.execute(
                "UPDATE items SET comment_count=?2, seen_comment_count=MIN(COALESCE(seen_comment_count, 0), ?2)
                 WHERE id=?1",
                params![item, comment_count],
            )?;
            ctx.touch_detail(*item);
        }
        Inverse::CommentBody { item, node, body, html } => {
            ctx.tx.execute(
                "UPDATE comments SET body=?3, body_html=?4, local_state=0 WHERE item_id=?1 AND node_id=?2",
                params![item, node, body, html],
            )?;
            ctx.touch_detail(*item);
        }
        Inverse::RestoreComment { item, node } => {
            ctx.tx.execute(
                "UPDATE comments SET local_state=0 WHERE item_id=?1 AND node_id=?2",
                params![item, node],
            )?;
            ctx.touch_detail(*item);
        }
        Inverse::Reaction { item, subject, content, before } => {
            match before {
                Some((count, viewer)) => ctx.tx.execute(
                    "UPDATE reactions SET count=?3, viewer_reacted=?4 WHERE subject_node=?1 AND content=?2",
                    params![subject, content, count, viewer],
                )?,
                None => ctx.tx.execute(
                    "DELETE FROM reactions WHERE subject_node=?1 AND content=?2",
                    params![subject, content],
                )?,
            };
            ctx.touch_detail(*item);
        }
        Inverse::ItemText { item, title, body, html } => {
            ctx.tx.execute(
                "UPDATE items SET title=?2, body=?3, body_html=?4, body_text=?5 WHERE id=?1",
                params![item, title, body, html, crate::markdown_to_text(body)],
            )?;
            crate::refresh_fts(ctx, *item)?;
            ctx.touch_detail(*item);
        }
        Inverse::Milestone { rows } => {
            for (id, m) in rows {
                ctx.tx.execute("UPDATE items SET milestone_id=?2 WHERE id=?1", params![id, m])?;
                ctx.touch(*id);
            }
        }
        Inverse::IssueType { rows } => {
            for (id, t) in rows {
                ctx.tx.execute("UPDATE items SET issue_type=?2 WHERE id=?1", params![id, t])?;
                ctx.touch_detail(*id);
            }
        }
        Inverse::Draft { item, draft } => {
            ctx.tx.execute("UPDATE pr_meta SET is_draft=?2 WHERE item_id=?1", params![item, draft])?;
            ctx.touch(*item);
        }
    }
    Ok(())
}

#[derive(Debug, Clone)]
pub struct Submit {
    pub action: Action,
    pub account: Option<AccountId>,
    pub undo_ms: i64,
}

impl Store {
    pub async fn submit(&self, submit: Submit) -> StoreResult<ActionReceipt> {
        let Submit { action, account, undo_ms } = submit;
        let action = match action {
            Action::MarkQueryRead { ctx } => {
                let ids = self.query_ids(ctx, 50_000).await?;
                Action::MarkRead { ids }
            }
            other => other,
        };
        self.write(ChangeReason::Op, move |ctx| {
            let token = uuid::Uuid::new_v4().to_string();
            let undo_until = ctx.now + undo_ms.max(0);
            let (inverse, affected) = apply_local(ctx, &action)?;
            let mut ops = Vec::new();
            if let Some(kind) = action.kind() {
                let op_id = uuid::Uuid::new_v4().to_string();
                ctx.tx.execute(
                    "INSERT INTO outbox(id, group_id, account_id, item_id, kind, payload, inverse, state, undo_until,
                        created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,'pending',?8,?9)",
                    params![
                        op_id,
                        token,
                        account,
                        affected.first(),
                        kind_str(kind),
                        serde_json::to_string(&action)?,
                        serde_json::to_string(&inverse)?,
                        undo_until,
                        ctx.now
                    ],
                )?;
                ctx.tx.execute(
                    "UPDATE items SET pending_ops=pending_ops+1 WHERE id IN rarray(?1)",
                    [id_array(&affected)],
                )?;
                ops.push(op_id);
                ctx.dirty(Domain::Outbox);
            }
            ctx.tx.execute(
                "INSERT INTO undo_journal(token, entries, ops, expires_at) VALUES(?1,?2,?3,?4)",
                params![token, serde_json::to_string(&inverse)?, serde_json::to_string(&ops)?, undo_until + 60_000],
            )?;
            ctx.tx.execute("DELETE FROM undo_journal WHERE expires_at < ?1", [ctx.now])?;
            Ok(ActionReceipt {
                token: Some(token),
                undo_until: (undo_ms > 0).then_some(undo_until),
                ops,
                affected,
            })
        })
        .await
    }

    pub async fn undo(&self, token: String) -> StoreResult<(zis_model::UndoOutcome, Vec<OpRow>)> {
        self.write(ChangeReason::Undo, move |ctx| {
            let row: Option<(String, String)> = ctx
                .tx
                .query_row("SELECT entries, ops FROM undo_journal WHERE token=?1", [&token], |r| {
                    Ok((r.get(0)?, r.get(1)?))
                })
                .optional()?;
            let Some((entries, ops)) = row else {
                return Ok((zis_model::UndoOutcome::Unknown, Vec::new()));
            };
            let inverse: Inverse = serde_json::from_str(&entries)?;
            let ops: Vec<String> = serde_json::from_str(&ops)?;
            let mut done_ops = Vec::new();
            for op in &ops {
                let state: Option<String> = ctx
                    .tx
                    .query_row("SELECT state FROM outbox WHERE id=?1", [op], |r| r.get(0))
                    .optional()?;
                match state.as_deref() {
                    Some("pending") => {
                        ctx.tx.execute(
                            "UPDATE outbox SET state='undone', completed_at=?2 WHERE id=?1",
                            params![op, ctx.now],
                        )?;
                        release_pending(ctx, op)?;
                    }
                    Some("done") => {
                        if let Some(row) = load_op(ctx, op)? {
                            done_ops.push(row);
                        }
                    }
                    Some(_) => return Ok((zis_model::UndoOutcome::TooLate, Vec::new())),
                    None => {}
                }
            }
            ctx.tx.execute("DELETE FROM undo_journal WHERE token=?1", [&token])?;
            if done_ops.is_empty() {
                revert_local(ctx, &inverse)?;
                ctx.dirty(Domain::Outbox);
                Ok((zis_model::UndoOutcome::Undone, Vec::new()))
            } else {
                Ok((zis_model::UndoOutcome::Compensating, done_ops))
            }
        })
        .await
    }

    pub async fn due_ops(&self, limit: i64) -> StoreResult<Vec<OpRow>> {
        self.read(move |c| {
            let now = crate::now_ms();
            let mut stmt = c.prepare(
                "SELECT id FROM outbox WHERE state IN ('pending','retry','verify') AND undo_until <= ?1
                   AND (next_attempt_at IS NULL OR next_attempt_at <= ?1)
                 ORDER BY created_at LIMIT ?2",
            )?;
            let ids: Vec<String> =
                stmt.query_map(params![now, limit], |r| r.get(0))?.collect::<Result<_, _>>()?;
            let mut out = Vec::new();
            for id in ids {
                if let Some(op) = load_op_conn(c, &id)? {
                    out.push(op);
                }
            }
            Ok(out)
        })
        .await
    }

    pub async fn next_op_due(&self) -> StoreResult<Option<i64>> {
        self.read(|c| {
            Ok(c.query_row(
                "SELECT MIN(MAX(undo_until, COALESCE(next_attempt_at, 0))) FROM outbox
                 WHERE state IN ('pending','retry','verify')",
                [],
                |r| r.get(0),
            )?)
        })
        .await
    }

    pub async fn op_state(
        &self,
        id: String,
        state: &'static str,
        error: Option<String>,
        retry_at: Option<i64>,
    ) -> StoreResult<()> {
        self.write(ChangeReason::Op, move |ctx| {
            ctx.tx.execute(
                "UPDATE outbox SET state=?2, last_error=?3, next_attempt_at=?4,
                    attempts=attempts + CASE WHEN ?2 IN ('retry','verify') THEN 1 ELSE 0 END,
                    sent_at=CASE WHEN ?2='sending' THEN ?5 ELSE sent_at END
                 WHERE id=?1",
                params![id, state, error, retry_at, ctx.now],
            )?;
            ctx.dirty(Domain::Outbox);
            Ok(())
        })
        .await
    }

    pub async fn op_wait(&self, id: String, error: String, retry_at: i64) -> StoreResult<()> {
        self.write(ChangeReason::Op, move |ctx| {
            ctx.tx.execute(
                "UPDATE outbox SET state='retry', last_error=?2, next_attempt_at=?3 WHERE id=?1",
                params![id, error, retry_at],
            )?;
            ctx.dirty(Domain::Outbox);
            Ok(())
        })
        .await
    }

    pub async fn retry_waiting_ops(&self) -> StoreResult<()> {
        self.raw_write(|c| {
            c.execute("UPDATE outbox SET next_attempt_at=NULL WHERE state='retry'", [])?;
            Ok(())
        })
        .await
    }

    pub async fn finish_op(&self, id: String, ok: bool, error: Option<String>) -> StoreResult<Option<OpRow>> {
        self.write(ChangeReason::Op, move |ctx| {
            let row = load_op(ctx, &id)?;
            if ok {
                ctx.tx.execute(
                    "UPDATE outbox SET state='done', completed_at=?2, last_error=NULL WHERE id=?1",
                    params![id, ctx.now],
                )?;
            } else {
                ctx.tx.execute(
                    "UPDATE outbox SET state='failed', completed_at=?2, last_error=?3 WHERE id=?1",
                    params![id, ctx.now, error],
                )?;
                let inverse: Option<String> = ctx
                    .tx
                    .query_row("SELECT inverse FROM outbox WHERE id=?1", [&id], |r| r.get(0))
                    .optional()?
                    .flatten();
                if let Some(inv) = inverse.and_then(|j| serde_json::from_str::<Inverse>(&j).ok()) {
                    revert_local(ctx, &inv)?;
                }
            }
            release_pending(ctx, &id)?;
            ctx.tx.execute(
                "DELETE FROM outbox WHERE state IN ('done','undone','failed') AND completed_at < ?1",
                [ctx.now - 7 * 86_400_000],
            )?;
            ctx.dirty(Domain::Outbox);
            Ok(row)
        })
        .await
    }

    pub async fn ops(&self) -> StoreResult<Vec<OpStatus>> {
        self.read(|c| {
            let mut stmt = c.prepare(
                "SELECT id FROM outbox WHERE state NOT IN ('done','undone') OR completed_at > ?1
                 ORDER BY created_at DESC LIMIT 100",
            )?;
            let ids: Vec<String> =
                stmt.query_map([crate::now_ms() - 600_000], |r| r.get(0))?.collect::<Result<_, _>>()?;
            let mut out = Vec::new();
            for id in ids {
                if let Some(op) = load_op_conn(c, &id)? {
                    out.push(OpStatus {
                        op_id: op.id,
                        kind: op.kind,
                        state: op.state,
                        item_ids: item_ids(&op.action),
                        error: op.last_error,
                        lost_text: None,
                        undo_until: op.undo_until,
                        created_at: op.created_at,
                    });
                }
            }
            Ok(out)
        })
        .await
    }

    pub async fn resend_ops_after_restart(&self) -> StoreResult<()> {
        self.raw_write(|c| {
            c.execute("UPDATE outbox SET state='verify' WHERE state='sending'", [])?;
            Ok(())
        })
        .await
    }

    pub async fn replace_pending_comment(&self, item: ItemId, temp: String) -> StoreResult<()> {
        self.write(ChangeReason::Op, move |ctx| {
            ctx.tx.execute("DELETE FROM comments WHERE item_id=?1 AND node_id=?2", params![item, temp])?;
            ctx.touch_detail(item);
            Ok(())
        })
        .await
    }
}

fn release_pending(ctx: &mut WriteCtx<'_>, op: &str) -> StoreResult<()> {
    let payload: Option<String> =
        ctx.tx.query_row("SELECT payload FROM outbox WHERE id=?1", [op], |r| r.get(0)).optional()?;
    if let Some(action) = payload.and_then(|p| serde_json::from_str::<Action>(&p).ok()) {
        let ids = item_ids(&action);
        ctx.tx.execute(
            "UPDATE items SET pending_ops=MAX(pending_ops-1, 0) WHERE id IN rarray(?1)",
            [id_array(&ids)],
        )?;
        ctx.touch_many(&ids);
    }
    Ok(())
}

fn load_op(ctx: &WriteCtx<'_>, id: &str) -> StoreResult<Option<OpRow>> {
    load_op_conn(&ctx.tx, id)
}

fn load_op_conn(c: &rusqlite::Connection, id: &str) -> StoreResult<Option<OpRow>> {
    let row = c
        .query_row(
            "SELECT id, group_id, account_id, item_id, kind, payload, state, undo_until, attempts, created_at, last_error
             FROM outbox WHERE id=?1",
            [id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Option<i64>>(2)?,
                    r.get::<_, Option<i64>>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, i64>(7)?,
                    r.get::<_, i64>(8)?,
                    r.get::<_, i64>(9)?,
                    r.get::<_, Option<String>>(10)?,
                ))
            },
        )
        .optional()?;
    let Some((id, group, account, item, kind, payload, state, undo_until, attempts, created, err)) = row
    else {
        return Ok(None);
    };
    let kind = parse_kind(&kind).ok_or_else(|| StoreError::Invalid(format!("unknown op kind {kind}")))?;
    let action: Action = serde_json::from_str(&payload)?;
    Ok(Some(OpRow {
        id,
        group_id: group,
        account_id: account,
        item_id: item,
        kind,
        action,
        state: parse_state(&state),
        undo_until,
        attempts,
        created_at: created,
        last_error: err,
    }))
}

pub fn compensate(action: &Action) -> Option<Action> {
    Some(match action {
        Action::Close { ids, .. } => Action::Reopen { ids: ids.clone() },
        Action::Reopen { ids } => {
            Action::Close { ids: ids.clone(), reason: zis_model::CloseReason::Completed }
        }
        Action::Labels { ids, add, remove } => {
            Action::Labels { ids: ids.clone(), add: remove.clone(), remove: add.clone() }
        }
        Action::Assignees { ids, add, remove } => {
            Action::Assignees { ids: ids.clone(), add: remove.clone(), remove: add.clone() }
        }
        Action::React { item_id, subject_id, content, on } => {
            Action::React { item_id: *item_id, subject_id: subject_id.clone(), content: *content, on: !on }
        }
        _ => return None,
    })
}
