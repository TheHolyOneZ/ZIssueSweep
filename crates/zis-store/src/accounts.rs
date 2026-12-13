use rusqlite::{Connection, OptionalExtension, Row, params};
use zis_model::{Account, AccountId, AccountKind, AccountPatch, ChangeReason, RateBudget, TokenStorage};

use crate::{Domain, MeSet, Store, StoreError, StoreResult};

#[derive(Debug, Clone)]
pub struct NewAccount {
    pub host: String,
    pub user_node_id: String,
    pub login: String,
    pub name: Option<String>,
    pub avatar_url: String,
    pub kind: AccountKind,
    pub scopes: Vec<String>,
    pub secret_ref: String,
    pub storage: TokenStorage,
}

#[derive(Debug, Clone)]
pub struct AccountSecret {
    pub id: AccountId,
    pub host: String,
    pub login: String,
    pub secret_ref: String,
    pub storage: TokenStorage,
    pub enabled: bool,
}

const COLS: &str = "id, host, login, name, avatar_url, kind, scopes, notifications_ok, enabled, storage,
    status, status_detail, rate_remaining, rate_limit, rate_reset_at, position";

fn kind_str(k: AccountKind) -> &'static str {
    match k {
        AccountKind::Oauth => "oauth",
        AccountKind::Pat => "pat",
        AccountKind::Gh => "gh",
    }
}

fn parse_kind(s: &str) -> AccountKind {
    match s {
        "oauth" => AccountKind::Oauth,
        "gh" => AccountKind::Gh,
        _ => AccountKind::Pat,
    }
}

fn storage_str(s: TokenStorage) -> &'static str {
    match s {
        TokenStorage::Keychain => "keychain",
        TokenStorage::File => "file",
    }
}

fn parse_storage(s: &str) -> TokenStorage {
    if s == "keychain" { TokenStorage::Keychain } else { TokenStorage::File }
}

fn row_account(r: &Row) -> rusqlite::Result<Account> {
    let status: String = r.get(10)?;
    let detail: Option<String> = r.get(11)?;
    let remaining: Option<i64> = r.get(12)?;
    let limit: Option<i64> = r.get(13)?;
    let reset: Option<i64> = r.get(14)?;
    Ok(Account {
        id: r.get(0)?,
        host: r.get(1)?,
        login: r.get(2)?,
        name: r.get(3)?,
        avatar_url: r.get(4)?,
        kind: parse_kind(&r.get::<_, String>(5)?),
        scopes: serde_json::from_str(&r.get::<_, String>(6)?).unwrap_or_default(),
        notifications_ok: r.get(7)?,
        enabled: r.get(8)?,
        storage: parse_storage(&r.get::<_, String>(9)?),
        signed_out: status == "unauthorized",
        last_error: if status == "ok" { None } else { detail.or(Some(status)) },
        rate: match (remaining, limit, reset) {
            (Some(remaining), Some(limit), Some(reset_at)) => Some(RateBudget { remaining, limit, reset_at }),
            _ => None,
        },
        position: r.get(15)?,
    })
}

pub fn list_accounts(c: &Connection) -> StoreResult<Vec<Account>> {
    let mut stmt = c.prepare(&format!("SELECT {COLS} FROM accounts ORDER BY position, id"))?;
    let rows = stmt.query_map([], row_account)?.collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn get_account(c: &Connection, id: AccountId) -> StoreResult<Account> {
    c.query_row(&format!("SELECT {COLS} FROM accounts WHERE id=?1"), [id], row_account)
        .optional()?
        .ok_or_else(|| StoreError::NotFound(format!("account {id}")))
}

pub fn load_me(c: &Connection) -> StoreResult<MeSet> {
    let mut me = MeSet::default();
    let mut stmt = c.prepare("SELECT host, login FROM accounts WHERE enabled=1")?;
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
    for row in rows {
        let (host, login) = row?;
        me.logins.entry(host).or_default().push(login);
    }
    Ok(me)
}

impl Store {
    pub async fn accounts(&self) -> StoreResult<Vec<Account>> {
        self.read(list_accounts).await
    }

    pub async fn account(&self, id: AccountId) -> StoreResult<Account> {
        self.read(move |c| get_account(c, id)).await
    }

    pub async fn account_secrets(&self) -> StoreResult<Vec<AccountSecret>> {
        self.read(|c| {
            let mut stmt = c.prepare("SELECT id, host, login, secret_ref, storage, enabled FROM accounts")?;
            let rows = stmt
                .query_map([], |r| {
                    Ok(AccountSecret {
                        id: r.get(0)?,
                        host: r.get(1)?,
                        login: r.get(2)?,
                        secret_ref: r.get(3)?,
                        storage: parse_storage(&r.get::<_, String>(4)?),
                        enabled: r.get(5)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
        .await
    }

    pub async fn refresh_me(&self) -> StoreResult<()> {
        let me = self.read(load_me).await?;
        self.set_me(me);
        Ok(())
    }

    pub async fn find_account(
        &self,
        host: String,
        user_node_id: String,
    ) -> StoreResult<Option<AccountSecret>> {
        self.read(move |c| {
            Ok(c.query_row(
                "SELECT id, host, login, secret_ref, storage, enabled FROM accounts WHERE host=?1 AND user_node_id=?2",
                params![host, user_node_id],
                |r| {
                    Ok(AccountSecret {
                        id: r.get(0)?,
                        host: r.get(1)?,
                        login: r.get(2)?,
                        secret_ref: r.get(3)?,
                        storage: parse_storage(&r.get::<_, String>(4)?),
                        enabled: r.get(5)?,
                    })
                },
            )
            .optional()?)
        })
        .await
    }

    pub async fn upsert_account(&self, a: NewAccount) -> StoreResult<Account> {
        let id = self
            .write(ChangeReason::Local, move |ctx| {
                let position: i64 =
                    ctx.tx.query_row("SELECT COALESCE(MAX(position)+1, 0) FROM accounts", [], |r| r.get(0))?;
                let id: i64 = ctx.tx.query_row(
                    "INSERT INTO accounts(host, user_node_id, login, name, avatar_url, kind, scopes, secret_ref,
                        storage, position, created_at, verified_at, status, status_detail)
                     VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?11,'ok',NULL)
                     ON CONFLICT(host, user_node_id) DO UPDATE SET login=excluded.login, name=excluded.name,
                        avatar_url=excluded.avatar_url, kind=excluded.kind, scopes=excluded.scopes,
                        secret_ref=excluded.secret_ref, storage=excluded.storage, verified_at=excluded.verified_at,
                        status='ok', status_detail=NULL, enabled=1
                     RETURNING id",
                    params![
                        a.host,
                        a.user_node_id,
                        a.login,
                        a.name,
                        a.avatar_url,
                        kind_str(a.kind),
                        serde_json::to_string(&a.scopes)?,
                        a.secret_ref,
                        storage_str(a.storage),
                        position,
                        ctx.now
                    ],
                    |r| r.get(0),
                )?;
                ctx.dirty(Domain::Accounts);
                Ok(id)
            })
            .await?;
        self.refresh_me().await?;
        self.account(id).await
    }

    pub async fn update_account(&self, id: AccountId, patch: AccountPatch) -> StoreResult<Account> {
        self.write(ChangeReason::Local, move |ctx| {
            if let Some(enabled) = patch.enabled {
                ctx.tx.execute("UPDATE accounts SET enabled=?2 WHERE id=?1", params![id, enabled])?;
            }
            if let Some(position) = patch.position {
                ctx.tx.execute("UPDATE accounts SET position=?2 WHERE id=?1", params![id, position])?;
            }
            ctx.dirty(Domain::Accounts);
            Ok(())
        })
        .await?;
        self.refresh_me().await?;
        self.account(id).await
    }

    pub async fn set_account_capabilities(&self, id: AccountId, notifications_ok: bool) -> StoreResult<()> {
        self.raw_write(move |c| {
            c.execute("UPDATE accounts SET notifications_ok=?2 WHERE id=?1", params![id, notifications_ok])?;
            Ok(())
        })
        .await
    }

    pub async fn set_account_status(
        &self,
        id: AccountId,
        status: &'static str,
        detail: Option<String>,
    ) -> StoreResult<()> {
        self.write(ChangeReason::Sync, move |ctx| {
            ctx.tx.execute(
                "UPDATE accounts SET status=?2, status_detail=?3 WHERE id=?1",
                params![id, status, detail],
            )?;
            ctx.dirty(Domain::Accounts);
            Ok(())
        })
        .await
    }

    pub async fn set_account_rate(&self, id: AccountId, rate: RateBudget) -> StoreResult<()> {
        self.raw_write(move |c| {
            c.execute(
                "UPDATE accounts SET rate_remaining=?2, rate_limit=?3, rate_reset_at=?4 WHERE id=?1",
                params![id, rate.remaining, rate.limit, rate.reset_at],
            )?;
            Ok(())
        })
        .await
    }

    pub async fn notif_state(&self, id: AccountId) -> StoreResult<(Option<String>, Option<i64>)> {
        self.read(move |c| {
            Ok(c.query_row(
                "SELECT notif_last_modified, notif_poll_s FROM accounts WHERE id=?1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )?)
        })
        .await
    }

    pub async fn set_notif_state(
        &self,
        id: AccountId,
        last_modified: Option<String>,
        poll: Option<i64>,
    ) -> StoreResult<()> {
        self.raw_write(move |c| {
            c.execute(
                "UPDATE accounts SET notif_last_modified=COALESCE(?2, notif_last_modified),
                    notif_poll_s=COALESCE(?3, notif_poll_s) WHERE id=?1",
                params![id, last_modified, poll],
            )?;
            Ok(())
        })
        .await
    }

    pub async fn remove_account(&self, id: AccountId, wipe: bool) -> StoreResult<Option<String>> {
        self.bump_epoch(id);
        let secret = self
            .write(ChangeReason::Local, move |ctx| {
                let secret: Option<String> = ctx
                    .tx
                    .query_row("SELECT secret_ref FROM accounts WHERE id=?1", [id], |r| r.get(0))
                    .optional()?;
                ctx.tx.execute("DELETE FROM accounts WHERE id=?1", [id])?;
                let orphan_filter = "NOT EXISTS (SELECT 1 FROM repo_access a WHERE a.repo_id = repos.id) AND manual = 0";
                if wipe {
                    ctx.tx.execute(&format!("DELETE FROM repos WHERE {orphan_filter}"), [])?;
                } else {
                    ctx.tx.execute(
                        &format!("UPDATE repos SET present=0, absent_since=?1 WHERE {orphan_filter}"),
                        [ctx.now],
                    )?;
                }
                let remaining: i64 = ctx.tx.query_row("SELECT COUNT(*) FROM accounts", [], |r| r.get(0))?;
                if remaining == 0 && wipe {
                    ctx.tx.execute_batch(
                        "DELETE FROM repos; DELETE FROM change_log; DELETE FROM outbox; DELETE FROM undo_journal;
                         DELETE FROM items_fts;",
                    )?;
                }
                ctx.dirty(Domain::Accounts);
                ctx.dirty(Domain::Repos);
                ctx.counts_dirty_all();
                Ok(secret)
            })
            .await?;
        self.refresh_me().await?;
        Ok(secret)
    }
}

impl crate::WriteCtx<'_> {
    pub fn counts_dirty_all(&mut self) {
        self.dirty(Domain::Repos);
    }
}
