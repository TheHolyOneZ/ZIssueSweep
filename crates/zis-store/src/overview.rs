use std::collections::HashMap;

use rusqlite::params;
use zis_model::{
    CacheStats, DayCount, ItemKind, ItemRef, ItemState, Lens, Overview, QueryCtx, Scope, ScopeRepo,
    WaitingItem,
};

use crate::{Env, Store, StoreResult, VISIBLE, counts, involves, item_url};

impl Store {
    pub async fn overview(&self) -> StoreResult<Overview> {
        let env = Env::from_settings(&self.settings(), crate::now_ms());
        self.read(move |c| {
            let lens = counts(c, &QueryCtx::new(Scope::All, Lens::Inbox, ""), &[], &env)?;
            let get = |l: Lens| lens.lenses.iter().find(|x| x.lens == l).map(|x| x.count).unwrap_or(0);
            let (open_issues, open_prs, closed_recent, repos_with_items): (i64, i64, i64, i64) = c.query_row(
                &format!(
                    "SELECT COALESCE(SUM(i.state='open' AND i.kind='issue'),0), COALESCE(SUM(i.state='open' AND i.kind='pr'),0),
                            COALESCE(SUM(i.state != 'open' AND i.closed_at > ?1),0), COUNT(DISTINCT CASE WHEN i.state='open' THEN i.repo_id END)
                     FROM items i JOIN repos r ON r.id = i.repo_id WHERE {VISIBLE}"
                ),
                [env.now - 30 * 86_400_000],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )?;
            let repos_tracked: i64 =
                c.query_row("SELECT COUNT(*) FROM repos WHERE present=1 AND excluded=0", [], |r| r.get(0))?;
            let review_requested: i64 = c.query_row(
                &format!(
                    "SELECT COUNT(*) FROM items i JOIN repos r ON r.id = i.repo_id WHERE {VISIBLE}
                     AND i.kind='pr' AND i.state='open' AND (i.involves & {}) != 0",
                    involves::REVIEW_REQUESTED | involves::TEAM_REVIEW_REQUESTED
                ),
                [],
                |r| r.get(0),
            )?;

            let mut scope = Vec::new();
            {
                let mut stmt = c.prepare("SELECT r.id, r.owner, r.name, r.hue,
                            COALESCE(SUM(i.state='open'), 0),
                            COALESCE(SUM(i.unread_kind IN (1,2) AND i.snoozed_until IS NULL), 0),
                            MAX(i.last_activity_at)
                     FROM repos r LEFT JOIN items i ON i.repo_id = r.id AND i.deleted_at IS NULL
                     WHERE r.present=1 AND r.excluded=0
                     GROUP BY r.id ORDER BY lower(r.owner), lower(r.name)")?;
                let rows = stmt.query_map([], |r| {
                    let owner: String = r.get(1)?;
                    let name: String = r.get(2)?;
                    let full = format!("{owner}/{name}");
                    let hue: Option<i32> = r.get(3)?;
                    Ok(ScopeRepo {
                        repo_id: r.get(0)?,
                        hue: hue.unwrap_or_else(|| crate::repo_hue(&full)),
                        full_name: full,
                        owner,
                        open: r.get(4)?,
                        unread: r.get(5)?,
                        last_activity_at: r.get(6)?,
                    })
                })?;
                for row in rows {
                    scope.push(row?);
                }
            }

            let days_back = 26 * 7;
            let start = env.now - days_back * 86_400_000;
            let mut by_day: HashMap<String, DayCount> = HashMap::new();
            let fmt = |ms: i64| {
                chrono::DateTime::from_timestamp_millis(ms)
                    .map(|d| d.with_timezone(&chrono::Local).format("%Y-%m-%d").to_string())
                    .unwrap_or_default()
            };
            {
                let mut stmt = c.prepare(&format!(
                    "SELECT i.created_at, i.closed_at FROM items i JOIN repos r ON r.id = i.repo_id
                     WHERE {VISIBLE} AND (i.created_at > ?1 OR i.closed_at > ?1)"
                ))?;
                let rows = stmt.query_map([start], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, Option<i64>>(1)?)))?;
                for row in rows {
                    let (created, closed) = row?;
                    if created > start {
                        let d = fmt(created);
                        by_day
                            .entry(d.clone())
                            .or_insert(DayCount { day: d, opened: 0, closed: 0, activity: 0 })
                            .opened += 1;
                    }
                    if let Some(cl) = closed.filter(|c| *c > start) {
                        let d = fmt(cl);
                        by_day
                            .entry(d.clone())
                            .or_insert(DayCount { day: d, opened: 0, closed: 0, activity: 0 })
                            .closed += 1;
                    }
                }
                let mut stmt = c.prepare("SELECT at FROM change_log WHERE at > ?1")?;
                let rows = stmt.query_map([start], |r| r.get::<_, i64>(0))?;
                for row in rows {
                    let d = fmt(row?);
                    by_day.entry(d.clone()).or_insert(DayCount { day: d, opened: 0, closed: 0, activity: 0 }).activity += 1;
                }
            }
            let mut days = Vec::with_capacity(days_back as usize);
            for back in (0..days_back).rev() {
                let d = fmt(env.now - back * 86_400_000);
                days.push(by_day.remove(&d).unwrap_or(DayCount { day: d, opened: 0, closed: 0, activity: 0 }));
            }

            let mut waiting = Vec::new();
            {
                let mut stmt = c.prepare(&format!(
                    "SELECT i.id, i.kind, i.number, i.title, r.host, r.owner || '/' || r.name, r.hue, i.last_activity_at
                     FROM items i JOIN repos r ON r.id = i.repo_id
                     WHERE {VISIBLE} AND i.state='open' AND (i.involves & {}) = 0 AND i.last_actor_is_me = 0
                       AND r.muted = 0 AND i.muted = 0 AND i.snoozed_until IS NULL
                     ORDER BY i.last_activity_at ASC LIMIT 8",
                    involves::AUTHOR
                ))?;
                let rows = stmt.query_map(params![], |r| {
                    let kind = ItemKind::parse(&r.get::<_, String>(1)?);
                    let host: String = r.get(4)?;
                    let full: String = r.get(5)?;
                    let number: i64 = r.get(2)?;
                    let hue: Option<i32> = r.get(6)?;
                    Ok(WaitingItem {
                        repo_hue: hue.unwrap_or_else(|| crate::repo_hue(&full)),
                        item: ItemRef {
                            id: Some(r.get(0)?),
                            kind,
                            url: item_url(&host, &full, kind, number),
                            repo_full_name: full,
                            number,
                            title: r.get(3)?,
                            state: ItemState::Open,
                        },
                        since: r.get(7)?,
                    })
                })?;
                for row in rows {
                    waiting.push(row?);
                }
            }

            Ok(Overview {
                unread: get(Lens::Inbox),
                needs_reply: get(Lens::NeedsReply),
                review_requested,
                assigned: get(Lens::Assigned),
                open_issues,
                open_prs,
                stale: get(Lens::Stale),
                closed_recent,
                repos_tracked,
                repos_with_items,
                scope,
                days,
                waiting,
            })
        })
        .await
    }

    pub async fn cache_stats(&self) -> StoreResult<CacheStats> {
        let path = self.path().to_path_buf();
        self.read(move |c| {
            let q = |sql: &str| -> rusqlite::Result<i64> { c.query_row(sql, [], |r| r.get(0)) };
            let size = std::fs::metadata(&path).map(|m| m.len() as i64).unwrap_or(0)
                + std::fs::metadata(path.with_extension("db-wal")).map(|m| m.len() as i64).unwrap_or(0);
            Ok(CacheStats {
                db_bytes: size,
                repos: q("SELECT COUNT(*) FROM repos")?,
                items: q("SELECT COUNT(*) FROM items")?,
                comments: q("SELECT COUNT(*) FROM comments")?,
                pending_ops: q("SELECT COUNT(*) FROM outbox WHERE state NOT IN ('done','undone','failed')")?,
            })
        })
        .await
    }

    pub async fn compact(&self) -> StoreResult<()> {
        self.raw_write(|c| {
            c.execute_batch(
                "PRAGMA optimize; PRAGMA incremental_vacuum(4000); PRAGMA wal_checkpoint(TRUNCATE);",
            )?;
            Ok(())
        })
        .await
    }

    pub async fn reset_all(&self) -> StoreResult<()> {
        self.raw_write(|c| {
            let tables: Vec<String> = c
                .prepare(
                    "SELECT name FROM sqlite_master WHERE type = 'table'
                     AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'items_fts_%'",
                )?
                .query_map([], |r| r.get(0))?
                .collect::<Result<_, _>>()?;
            c.execute_batch("BEGIN; PRAGMA defer_foreign_keys = ON;")?;
            for t in &tables {
                if let Err(e) = c.execute(&format!("DELETE FROM \"{}\"", t.replace('"', "\"\"")), []) {
                    let _ = c.execute_batch("ROLLBACK;");
                    return Err(e.into());
                }
            }
            c.execute_batch("COMMIT; VACUUM;")?;
            Ok(())
        })
        .await?;
        self.set_settings_cache(zis_model::Settings::default());
        Ok(())
    }

    pub async fn clear_cache(&self) -> StoreResult<()> {
        self.raw_write(|c| {
            c.execute_batch(
                "BEGIN; DELETE FROM items; DELETE FROM items_fts; DELETE FROM change_log; DELETE FROM labels;
                 DELETE FROM milestones; UPDATE repo_sync SET issues_wm=NULL, prs_wm=NULL, probe_issue_top=NULL,
                 probe_pr_top=NULL, import_state='pending', backfill_window=NULL, backfill_issue_cursor=NULL,
                 backfill_pr_cursor=NULL, backfill_done_at=NULL; COMMIT; VACUUM;",
            )?;
            Ok(())
        })
        .await
    }
}
