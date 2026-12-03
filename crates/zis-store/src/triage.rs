use rusqlite::params;
use serde::{Deserialize, Serialize};
use zis_model::{ChangeReason, ItemId, QueryCtx};

use crate::{Store, StoreResult, WriteCtx, id_array, matching_ids, recompute_unread};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TriageRow {
    pub id: ItemId,
    pub seen_at: Option<i64>,
    pub seen_updated_at: Option<i64>,
    pub seen_comment_count: Option<i64>,
    pub snoozed_until: Option<i64>,
}

pub fn snapshot_triage(ctx: &WriteCtx<'_>, ids: &[ItemId]) -> StoreResult<Vec<TriageRow>> {
    let mut stmt = ctx.tx.prepare(
        "SELECT id, seen_at, seen_updated_at, seen_comment_count, snoozed_until FROM items WHERE id IN rarray(?1)",
    )?;
    let rows = stmt
        .query_map([id_array(ids)], |r| {
            Ok(TriageRow {
                id: r.get(0)?,
                seen_at: r.get(1)?,
                seen_updated_at: r.get(2)?,
                seen_comment_count: r.get(3)?,
                snoozed_until: r.get(4)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn restore_triage(ctx: &mut WriteCtx<'_>, rows: &[TriageRow]) -> StoreResult<()> {
    for row in rows {
        ctx.tx.execute(
            "UPDATE items SET seen_at=?2, seen_updated_at=?3, seen_comment_count=?4, snoozed_until=?5 WHERE id=?1",
            params![row.id, row.seen_at, row.seen_updated_at, row.seen_comment_count, row.snoozed_until],
        )?;
    }
    let ids: Vec<ItemId> = rows.iter().map(|r| r.id).collect();
    recompute_unread(ctx, &ids)?;
    ctx.touch_many(&ids);
    Ok(())
}

pub fn mark_read_rows(ctx: &mut WriteCtx<'_>, ids: &[ItemId]) -> StoreResult<()> {
    ctx.tx.execute(
        "UPDATE items SET seen_at=?2, seen_updated_at=significant_at, seen_comment_count=comment_count, unread_kind=0
         WHERE id IN rarray(?1)",
        params![id_array(ids), ctx.now],
    )?;
    ctx.touch_many(ids);
    Ok(())
}

pub fn mark_unread_rows(ctx: &mut WriteCtx<'_>, ids: &[ItemId]) -> StoreResult<()> {
    ctx.tx.execute(
        "UPDATE items SET seen_at=NULL, seen_updated_at=NULL, seen_comment_count=NULL, unread_kind=1
         WHERE id IN rarray(?1)",
        [id_array(ids)],
    )?;
    ctx.touch_many(ids);
    Ok(())
}

pub fn snooze_rows(ctx: &mut WriteCtx<'_>, ids: &[ItemId], until: Option<i64>) -> StoreResult<()> {
    ctx.tx
        .execute("UPDATE items SET snoozed_until=?2 WHERE id IN rarray(?1)", params![id_array(ids), until])?;
    if until.is_some() {
        ctx.tx.execute(
            "UPDATE items SET seen_at=?2, seen_updated_at=significant_at, seen_comment_count=comment_count, unread_kind=0
             WHERE id IN rarray(?1)",
            params![id_array(ids), ctx.now],
        )?;
    }
    ctx.touch_many(ids);
    Ok(())
}

impl Store {
    pub async fn mark_seen_quiet(&self, id: ItemId) -> StoreResult<bool> {
        self.write(ChangeReason::Local, move |ctx| {
            let unread: i64 =
                ctx.tx.query_row("SELECT unread_kind FROM items WHERE id=?1", [id], |r| r.get(0))?;
            if unread == 0 {
                return Ok(false);
            }
            mark_read_rows(ctx, &[id])?;
            Ok(true)
        })
        .await
    }

    pub async fn query_ids(&self, ctx: QueryCtx, limit: i64) -> StoreResult<Vec<ItemId>> {
        let env = crate::Env::from_settings(&self.settings(), crate::now_ms());
        self.read(move |c| matching_ids(c, &ctx, &env, None, limit)).await
    }
}
