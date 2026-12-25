use std::collections::HashMap;

use rusqlite::{OptionalExtension, params};
use zis_model::{AccountId, ChangeReason, ItemId, RepoId, remote::RemoteRepo};

use crate::{Store, StoreResult, involves};

pub enum Participation {
    Tracked(RepoId),
    Skipped,
}

impl Store {
    pub async fn participant_repos(
        &self,
        account: AccountId,
        host: String,
        repos: Vec<RemoteRepo>,
        allow_new: bool,
    ) -> StoreResult<HashMap<String, Participation>> {
        self.write(ChangeReason::Sync, move |ctx| {
            let mut out = HashMap::new();
            let mut added = false;
            for repo in &repos {
                if out.contains_key(&repo.node_id) {
                    continue;
                }
                let known: Option<(RepoId, bool, bool, bool)> = ctx
                    .tx
                    .query_row(
                        "SELECT id, only_mine, excluded, present FROM repos WHERE host=?1 AND node_id=?2",
                        params![host, repo.node_id],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
                    )
                    .optional()?;
                let id = match known {
                    Some((_, _, true, _)) => {
                        out.insert(repo.node_id.clone(), Participation::Skipped);
                        continue;
                    }
                    Some((_, false, _, true)) => {
                        out.insert(repo.node_id.clone(), Participation::Skipped);
                        continue;
                    }
                    Some((id, _, _, _)) => {
                        crate::repos::rename_repo(&ctx.tx, id, &repo.owner, &repo.name)?;
                        id
                    }
                    None if allow_new => {
                        added = true;
                        crate::repos::upsert_remote_repo(ctx, &host, repo)?
                    }
                    None => {
                        out.insert(repo.node_id.clone(), Participation::Skipped);
                        continue;
                    }
                };
                ctx.tx.execute(
                    "UPDATE repos SET description=?2, is_private=?3, is_archived=?4, has_issues=?5,
                         pushed_at=COALESCE(?6, pushed_at), present=1, absent_since=NULL WHERE id=?1",
                    params![
                        id,
                        repo.description,
                        repo.is_private,
                        repo.is_archived,
                        repo.has_issues,
                        repo.pushed_at
                    ],
                )?;
                let inserted = ctx.tx.execute(
                    "INSERT INTO repo_access(repo_id, account_id, affiliation, permission, seen_at)
                     VALUES(?1,?2,'participant',?3,?4)
                     ON CONFLICT(repo_id, account_id) DO UPDATE SET
                        permission=COALESCE(excluded.permission, repo_access.permission)",
                    params![id, account, repo.viewer_permission.map(|p| p.as_str()), ctx.now],
                )?;
                if inserted > 0 {
                    added = true;
                }
                out.insert(repo.node_id.clone(), Participation::Tracked(id));
            }
            if added {
                crate::repos::reassign_sync_accounts(ctx)?;
                let outside = ctx.settings.outside_only_mine;
                let flips = crate::refresh_scopes(ctx, outside)?;
                for id in flips.to_all {
                    if let Some(p) =
                        out.values_mut().find(|p| matches!(p, Participation::Tracked(r) if *r == id))
                    {
                        *p = Participation::Skipped;
                    }
                }
                ctx.counts_dirty_all();
            }
            Ok(out)
        })
        .await
    }

    pub async fn has_only_mine(&self, account: AccountId) -> StoreResult<bool> {
        self.read(move |c| {
            Ok(c.query_row(
                "SELECT EXISTS (SELECT 1 FROM repos WHERE sync_account_id=?1 AND only_mine=1 AND present=1
                                AND excluded=0)",
                [account],
                |r| r.get(0),
            )?)
        })
        .await
    }

    pub async fn followed_nodes(&self, account: AccountId, limit: i64) -> StoreResult<Vec<String>> {
        self.read(move |c| {
            let mut stmt = c.prepare(&format!(
                "SELECT i.node_id FROM items i JOIN repos r ON r.id = i.repo_id
                 WHERE r.sync_account_id = ?1 AND r.only_mine = 1 AND r.excluded = 0 AND i.deleted_at IS NULL
                   AND (i.involves & {}) != 0 AND (i.involves & {}) = 0
                 ORDER BY i.state = 'open' DESC, i.updated_at DESC LIMIT ?2",
                involves::FOLLOWING,
                involves::AUTHOR | involves::COMMENTED | involves::PARTICIPATING
            ))?;
            let rows = stmt.query_map(params![account, limit], |r| r.get(0))?.collect::<Result<_, _>>()?;
            Ok(rows)
        })
        .await
    }

    pub async fn was_unfollowed(&self, host: String, node: String) -> StoreResult<bool> {
        self.read(move |c| {
            Ok(c.query_row(
                "SELECT EXISTS (SELECT 1 FROM kv WHERE key = ?1)",
                [format!("unfollowed:{host}:{node}")],
                |r| r.get(0),
            )?)
        })
        .await
    }

    pub async fn set_following(&self, id: ItemId, on: bool) -> StoreResult<bool> {
        self.write(ChangeReason::Local, move |ctx| {
            let (host, node): (String, String) =
                ctx.tx.query_row("SELECT host, node_id FROM items WHERE id=?1", [id], |r| {
                    Ok((r.get(0)?, r.get(1)?))
                })?;
            let marker = format!("unfollowed:{host}:{node}");
            if on {
                ctx.tx.execute("DELETE FROM kv WHERE key=?1", [&marker])?;
            } else {
                ctx.tx.execute(
                    "INSERT INTO kv(key, value) VALUES(?1, '1') ON CONFLICT(key) DO NOTHING",
                    [&marker],
                )?;
            }
            if on {
                ctx.tx.execute(
                    "UPDATE items SET involves = involves | ?2 WHERE id=?1",
                    params![id, involves::FOLLOWING],
                )?;
                ctx.touch(id);
                return Ok(true);
            }
            ctx.tx.execute(
                "UPDATE items SET involves = involves & ~?2 WHERE id=?1",
                params![id, involves::FOLLOWING],
            )?;
            let orphan: bool = ctx.tx.query_row(
                "SELECT r.only_mine = 1 AND i.involves = 0
                        AND NOT EXISTS (SELECT 1 FROM plans p WHERE p.item_id = i.id)
                 FROM items i JOIN repos r ON r.id = i.repo_id WHERE i.id=?1",
                [id],
                |r| r.get(0),
            )?;
            if orphan {
                ctx.tx.execute("DELETE FROM items_fts WHERE rowid=?1", [id])?;
                ctx.tx.execute("DELETE FROM items WHERE id=?1", [id])?;
                ctx.remove(id);
                return Ok(false);
            }
            ctx.touch(id);
            Ok(true)
        })
        .await
    }
}
