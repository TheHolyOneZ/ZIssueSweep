use std::collections::HashMap;

use rusqlite::{Connection, OptionalExtension, params};
use zis_model::{
    AccountId, Affiliation, ChangeReason, HistoryState, ItemId, Label, Milestone, MilestoneState, Permission,
    Repo, RepoAccess, RepoId, RepoPatch, SyncScope,
    remote::{RemoteLabel, RemoteMilestone, RemoteRepo},
};

use crate::{Store, StoreError, StoreResult, WriteCtx};

#[derive(Debug, Clone)]
pub struct SyncRepo {
    pub id: RepoId,
    pub node_id: String,
    pub host: String,
    pub full_name: String,
    pub has_issues: bool,
    pub pinned: bool,
    pub issues_wm: Option<i64>,
    pub prs_wm: Option<i64>,
    pub probe_issue_top: Option<i64>,
    pub probe_pr_top: Option<i64>,
    pub remote_open_issues: Option<i64>,
    pub remote_open_prs: Option<i64>,
    pub import_state: String,
    pub last_reconcile_at: Option<i64>,
    pub backfill_window: Option<String>,
    pub backfill_issue_cursor: Option<String>,
    pub backfill_pr_cursor: Option<String>,
    pub backfill_done_at: Option<i64>,
    pub consecutive_errors: i64,
    pub local_open_issues: i64,
    pub local_open_prs: i64,
}

#[derive(Debug, Clone, Default)]
pub struct ProbeResult {
    pub issue_top: Option<i64>,
    pub pr_top: Option<i64>,
    pub open_issues: i64,
    pub open_prs: i64,
    pub pushed_at: Option<i64>,
    pub archived: bool,
    pub permission: Option<Permission>,
    pub full_name: Option<String>,
}

pub fn repo_url(host: &str, full_name: &str) -> String {
    if host == zis_model::GITHUB_HOST {
        format!("https://github.com/{full_name}")
    } else {
        format!("https://{host}/{full_name}")
    }
}

const REPLACED: &str = "replaced:";

fn make_way(
    c: &Connection,
    host: &str,
    node_id: &str,
    owner: &str,
    name: &str,
) -> StoreResult<Option<RepoId>> {
    let stale: Option<RepoId> = c
        .query_row(
            "SELECT id FROM repos WHERE host=?1 AND owner=?2 COLLATE NOCASE AND name=?3 COLLATE NOCASE
               AND node_id != ?4",
            params![host, owner, name, node_id],
            |r| r.get(0),
        )
        .optional()?;
    if let Some(id) = stale {
        c.execute(
            "UPDATE repos SET name = name || '~' || id, present=0, absent_since=?2, sync_account_id=NULL
             WHERE id=?1",
            params![id, crate::now_ms()],
        )?;
    }
    Ok(stale)
}

fn remember_replaced(c: &Connection, old: RepoId, new: RepoId) -> StoreResult<()> {
    crate::settings::kv_set(c, &format!("{REPLACED}{old}"), &new.to_string())
}

fn rediscover_soon(c: &Connection) -> StoreResult<()> {
    c.execute("DELETE FROM kv WHERE key LIKE 'discovery:%'", [])?;
    Ok(())
}

pub(crate) fn rename_repo(c: &Connection, id: RepoId, owner: &str, name: &str) -> StoreResult<()> {
    let (host, node_id): (String, String) =
        c.query_row("SELECT host, node_id FROM repos WHERE id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?)))?;
    if let Some(old) = make_way(c, &host, &node_id, owner, name)? {
        remember_replaced(c, old, id)?;
        rediscover_soon(c)?;
    }
    c.execute("UPDATE repos SET owner=?2, name=?3 WHERE id=?1", params![id, owner, name])?;
    Ok(())
}

fn settle_replaced(ctx: &mut WriteCtx<'_>) -> StoreResult<()> {
    let pairs: Vec<(String, String)> = ctx
        .tx
        .prepare("SELECT key, value FROM kv WHERE key LIKE 'replaced:%'")?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<Result<_, _>>()?;
    for (key, value) in pairs {
        let old: Option<RepoId> = key.strip_prefix(REPLACED).and_then(|v| v.parse().ok());
        let new: Option<RepoId> = value.parse().ok();
        if let (Some(old), Some(new)) = (old, new) {
            ctx.tx.execute(
                "UPDATE repos SET pinned=MAX(repos.pinned, o.pinned), muted=MAX(repos.muted, o.muted),
                     excluded=MAX(repos.excluded, o.excluded), manual=MAX(repos.manual, o.manual),
                     hue=COALESCE(repos.hue, o.hue), scope=COALESCE(repos.scope, o.scope)
                 FROM repos o WHERE repos.id=?1 AND o.id=?2 AND o.present=0",
                params![new, old],
            )?;
            ctx.tx.execute("UPDATE repos SET manual=0 WHERE id=?1 AND present=0", [old])?;
        }
        ctx.tx.execute("DELETE FROM kv WHERE key=?1", [key])?;
    }
    Ok(())
}

const REPO_SELECT: &str = "
    SELECT r.id, r.host, r.node_id, r.owner, r.name, r.description, r.is_private, r.is_archived, r.is_fork,
           r.has_issues, r.pushed_at, r.pinned, r.muted, r.excluded, r.manual, r.present, r.hue,
           COALESCE(c.open_issues, 0), COALESCE(c.open_prs, 0), COALESCE(c.closed, 0),
           s.backfill_window, s.backfill_done_at, r.status, r.status_detail, s.last_error,
           COALESCE(c.unread, 0), s.last_fetch_at, r.scope, r.only_mine, c.active_at
    FROM repos r
    LEFT JOIN repo_sync s ON s.repo_id = r.id
    LEFT JOIN (
        SELECT repo_id,
               SUM(state = 'open' AND kind = 'issue') AS open_issues,
               SUM(state = 'open' AND kind = 'pr') AS open_prs,
               SUM(state != 'open') AS closed,
               SUM(unread_kind IN (1, 2) AND snoozed_until IS NULL) AS unread,
               MAX(updated_at) AS active_at
        FROM items WHERE deleted_at IS NULL GROUP BY repo_id
    ) c ON c.repo_id = r.id";

fn row_repo(r: &rusqlite::Row) -> rusqlite::Result<Repo> {
    let host: String = r.get(1)?;
    let owner: String = r.get(3)?;
    let name: String = r.get(4)?;
    let full_name = format!("{owner}/{name}");
    let history: Option<String> = r.get(20)?;
    let done: Option<i64> = r.get(21)?;
    let status: String = r.get(22)?;
    let detail: Option<String> = r.get(23)?;
    let sync_err: Option<String> = r.get(24)?;
    Ok(Repo {
        id: r.get(0)?,
        url: repo_url(&host, &full_name),
        host,
        owner,
        name,
        full_name,
        description: r.get(5)?,
        is_private: r.get(6)?,
        is_archived: r.get(7)?,
        is_fork: r.get(8)?,
        has_issues: r.get(9)?,
        pushed_at: r.get(10)?,
        access: Vec::new(),
        affiliation: Affiliation::Manual,
        permission: None,
        pinned: r.get(11)?,
        muted: r.get(12)?,
        excluded: r.get(13)?,
        manual: r.get(14)?,
        present: r.get(15)?,
        hue: r.get(16)?,
        scope: SyncScope::from_db(r.get::<_, Option<String>>(27)?.as_deref()),
        only_mine: r.get(28)?,
        open_issues: r.get(17)?,
        open_prs: r.get(18)?,
        closed: r.get(19)?,
        unread: r.get(25)?,
        active_at: r.get(29)?,
        last_synced_at: r.get(26)?,
        history: match (history.as_deref(), done) {
            (None | Some("off"), _) => HistoryState::Off,
            (_, Some(_)) => HistoryState::Done,
            _ => HistoryState::Pending,
        },
        error: if status != "ok" { detail.or(Some(status)) } else { sync_err },
    })
}

fn attach_access(c: &Connection, repos: &mut [Repo]) -> StoreResult<()> {
    let mut stmt = c.prepare("SELECT repo_id, account_id, affiliation, permission FROM repo_access")?;
    let mut map: HashMap<RepoId, Vec<RepoAccess>> = HashMap::new();
    let rows = stmt.query_map([], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            RepoAccess {
                account_id: r.get(1)?,
                affiliation: Affiliation::parse(&r.get::<_, String>(2)?),
                permission: r.get::<_, Option<String>>(3)?.as_deref().and_then(Permission::parse),
            },
        ))
    })?;
    for row in rows {
        let (repo, access) = row?;
        map.entry(repo).or_default().push(access);
    }
    for repo in repos.iter_mut() {
        if let Some(access) = map.remove(&repo.id) {
            repo.affiliation = access.iter().map(|a| a.affiliation).min().unwrap_or(Affiliation::Manual);
            repo.permission = access.iter().filter_map(|a| a.permission).max();
            repo.access = access;
        }
    }
    Ok(())
}

pub fn list_repos(c: &Connection) -> StoreResult<Vec<Repo>> {
    let mut stmt = c.prepare(&format!(
        "{REPO_SELECT} WHERE instr(r.name, '~') = 0 ORDER BY r.pinned DESC, lower(r.owner), lower(r.name)"
    ))?;
    let mut repos = stmt.query_map([], row_repo)?.collect::<Result<Vec<_>, _>>()?;
    attach_access(c, &mut repos)?;
    Ok(repos)
}

pub fn get_repo(c: &Connection, id: RepoId) -> StoreResult<Repo> {
    let mut stmt = c.prepare(&format!("{REPO_SELECT} WHERE r.id = ?1"))?;
    let mut repos = stmt.query_map([id], row_repo)?.collect::<Result<Vec<_>, _>>()?;
    attach_access(c, &mut repos)?;
    repos.pop().ok_or_else(|| StoreError::NotFound(format!("repo {id}")))
}

#[derive(Debug, Clone)]
pub struct RepoTarget {
    pub id: RepoId,
    pub host: String,
    pub node_id: String,
    pub owner: String,
    pub name: String,
    pub sync_account_id: Option<AccountId>,
}

impl RepoTarget {
    pub fn full_name(&self) -> String {
        format!("{}/{}", self.owner, self.name)
    }
}

pub fn repo_target(c: &Connection, id: RepoId) -> StoreResult<RepoTarget> {
    c.query_row("SELECT id, host, node_id, owner, name, sync_account_id FROM repos WHERE id=?1", [id], |r| {
        Ok(RepoTarget {
            id: r.get(0)?,
            host: r.get(1)?,
            node_id: r.get(2)?,
            owner: r.get(3)?,
            name: r.get(4)?,
            sync_account_id: r.get(5)?,
        })
    })
    .optional()?
    .ok_or_else(|| StoreError::NotFound(format!("repo {id}")))
}

pub fn accounts_for_repo(c: &Connection, repo: RepoId) -> StoreResult<Vec<(AccountId, Option<Permission>)>> {
    let mut stmt = c.prepare(
        "SELECT a.account_id, a.permission FROM repo_access a JOIN accounts x ON x.id = a.account_id
         WHERE a.repo_id=?1 AND x.enabled=1",
    )?;
    let rows = stmt
        .query_map([repo], |r| {
            Ok((r.get(0)?, r.get::<_, Option<String>>(1)?.as_deref().and_then(Permission::parse)))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub(crate) fn upsert_remote_repo(ctx: &mut WriteCtx<'_>, host: &str, r: &RemoteRepo) -> StoreResult<RepoId> {
    let (id, replaced) = upsert_repo(ctx, host, r, false)?;
    if replaced {
        rediscover_soon(&ctx.tx)?;
    }
    Ok(id)
}

fn upsert_repo(
    ctx: &mut WriteCtx<'_>,
    host: &str,
    r: &RemoteRepo,
    manual: bool,
) -> StoreResult<(RepoId, bool)> {
    let stale = make_way(&ctx.tx, host, &r.node_id, &r.owner, &r.name)?;
    let id: RepoId = ctx.tx.query_row(
        "INSERT INTO repos(host, node_id, owner, name, description, is_private, is_archived, is_fork, has_issues,
             pushed_at, manual, present, discovered_at)
         VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,1,?12)
         ON CONFLICT(host, node_id) DO UPDATE SET owner=excluded.owner, name=excluded.name,
             description=excluded.description, is_private=excluded.is_private, is_archived=excluded.is_archived,
             is_fork=excluded.is_fork, has_issues=excluded.has_issues, pushed_at=excluded.pushed_at,
             manual=MAX(repos.manual, excluded.manual), present=1, absent_since=NULL, status='ok', status_detail=NULL
         RETURNING id",
        params![
            host,
            r.node_id,
            r.owner,
            r.name,
            r.description,
            r.is_private,
            r.is_archived,
            r.is_fork,
            r.has_issues,
            r.pushed_at,
            manual,
            ctx.now
        ],
        |row| row.get(0),
    )?;
    ctx.tx.execute("INSERT OR IGNORE INTO repo_sync(repo_id) VALUES(?1)", [id])?;
    if let Some(old) = stale {
        remember_replaced(&ctx.tx, old, id)?;
    }
    Ok((id, stale.is_some()))
}

pub(crate) fn reassign_sync_accounts(ctx: &mut WriteCtx<'_>) -> StoreResult<()> {
    ctx.tx.execute(
        "UPDATE repos SET sync_account_id = (
            SELECT a.account_id FROM repo_access a JOIN accounts x ON x.id = a.account_id
            WHERE a.repo_id = repos.id AND x.enabled = 1
            ORDER BY CASE a.permission WHEN 'admin' THEN 5 WHEN 'maintain' THEN 4 WHEN 'write' THEN 3
                     WHEN 'triage' THEN 2 WHEN 'read' THEN 1 ELSE 0 END DESC,
                     (a.account_id = repos.sync_account_id) DESC, x.position
            LIMIT 1)",
        [],
    )?;
    Ok(())
}

const MAINTAINED: &str = "EXISTS (SELECT 1 FROM repo_access a WHERE a.repo_id = r.id
    AND (a.affiliation IN ('owner', 'member', 'collaborator', 'manual')
         OR a.permission IN ('triage', 'write', 'maintain', 'admin')))";

const CONTRIBUTED: &str =
    "EXISTS (SELECT 1 FROM repo_access a WHERE a.repo_id = r.id AND a.affiliation = 'contributor')";

pub fn wants_only_mine(
    scope: SyncScope,
    maintained: bool,
    contributed: bool,
    outside_only_mine: bool,
) -> bool {
    match scope {
        SyncScope::All => false,
        SyncScope::Mine => true,
        SyncScope::Auto if maintained => false,
        SyncScope::Auto if contributed => outside_only_mine,
        SyncScope::Auto => true,
    }
}

#[derive(Debug, Default)]
pub struct ScopeFlips {
    pub to_mine: Vec<RepoId>,
    pub to_all: Vec<RepoId>,
    pub pruned: Vec<ItemId>,
}

pub fn recompute_scopes(c: &Connection, outside_only_mine: bool) -> StoreResult<ScopeFlips> {
    let rows: Vec<(RepoId, bool, Option<String>, bool, bool)> = c
        .prepare(&format!("SELECT r.id, r.only_mine, r.scope, {MAINTAINED}, {CONTRIBUTED} FROM repos r"))?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?
        .collect::<Result<_, _>>()?;
    let mut flips = ScopeFlips::default();
    for (id, current, scope, maintained, contributed) in rows {
        let want =
            wants_only_mine(SyncScope::from_db(scope.as_deref()), maintained, contributed, outside_only_mine);
        if want == current {
            continue;
        }
        c.execute("UPDATE repos SET only_mine=?2 WHERE id=?1", params![id, want])?;
        if want {
            flips.to_mine.push(id);
        } else {
            c.execute(
                "UPDATE repo_sync SET import_state='pending', issues_wm=NULL, prs_wm=NULL, last_reconcile_at=NULL,
                     backfill_window=NULL, backfill_issue_cursor=NULL, backfill_pr_cursor=NULL, backfill_done_at=NULL
                 WHERE repo_id=?1",
                [id],
            )?;
            flips.to_all.push(id);
        }
    }
    if !flips.to_mine.is_empty() {
        let doomed: Vec<ItemId> = c
            .prepare(
                "SELECT i.id FROM items i WHERE i.repo_id IN rarray(?1) AND i.involves = 0
                   AND NOT EXISTS (SELECT 1 FROM plans p WHERE p.item_id = i.id)",
            )?
            .query_map([crate::id_array(&flips.to_mine)], |r| r.get(0))?
            .collect::<Result<_, _>>()?;
        if !doomed.is_empty() {
            c.execute("DELETE FROM items_fts WHERE rowid IN rarray(?1)", [crate::id_array(&doomed)])?;
            c.execute("DELETE FROM items WHERE id IN rarray(?1)", [crate::id_array(&doomed)])?;
        }
        flips.pruned = doomed;
    }
    Ok(flips)
}

pub(crate) fn refresh_scopes(ctx: &mut WriteCtx<'_>, outside_only_mine: bool) -> StoreResult<ScopeFlips> {
    let flips = recompute_scopes(&ctx.tx, outside_only_mine)?;
    for id in flips.to_mine.iter().chain(&flips.to_all) {
        ctx.touch_repo(*id);
    }
    for id in &flips.pruned {
        ctx.remove(*id);
    }
    Ok(flips)
}

impl Store {
    pub async fn repos(&self) -> StoreResult<Vec<Repo>> {
        self.read(list_repos).await
    }

    pub async fn repo(&self, id: RepoId) -> StoreResult<Repo> {
        self.read(move |c| get_repo(c, id)).await
    }

    pub async fn repo_target(&self, id: RepoId) -> StoreResult<RepoTarget> {
        self.read(move |c| repo_target(c, id)).await
    }

    pub async fn repo_by_name(
        &self,
        host: String,
        owner: String,
        name: String,
    ) -> StoreResult<Option<RepoId>> {
        self.read(move |c| {
            Ok(c.query_row(
                "SELECT id FROM repos WHERE host=?1 AND owner=?2 COLLATE NOCASE AND name=?3 COLLATE NOCASE",
                params![host, owner, name],
                |r| r.get(0),
            )
            .optional()?)
        })
        .await
    }

    pub async fn apply_discovery(
        &self,
        account: AccountId,
        epoch: u64,
        host: String,
        found: Vec<(RemoteRepo, Affiliation)>,
        include_forks: bool,
        include_archived: bool,
    ) -> StoreResult<usize> {
        self.write(ChangeReason::Sync, move |ctx| {
            ctx.guard(account, epoch)?;
            let mut seen = Vec::new();
            for (repo, affiliation) in &found {
                if (!include_forks && repo.is_fork && *affiliation == Affiliation::Contributor)
                    || (!include_archived && repo.is_archived)
                {
                    continue;
                }
                let (id, _) = upsert_repo(ctx, &host, repo, false)?;
                ctx.tx.execute(
                    "INSERT INTO repo_access(repo_id, account_id, affiliation, permission, seen_at)
                     VALUES(?1,?2,?3,?4,?5)
                     ON CONFLICT(repo_id, account_id) DO UPDATE SET affiliation=excluded.affiliation,
                        permission=excluded.permission, seen_at=excluded.seen_at",
                    params![
                        id,
                        account,
                        affiliation.as_str(),
                        repo.viewer_permission.map(|p| p.as_str()),
                        ctx.now
                    ],
                )?;
                seen.push(id);
            }
            ctx.tx.execute(
                "UPDATE repo_access SET affiliation='participant'
                 WHERE account_id=?1 AND seen_at < ?2 AND affiliation != 'manual'
                   AND EXISTS (SELECT 1 FROM items i WHERE i.repo_id = repo_access.repo_id
                               AND i.involves != 0 AND i.deleted_at IS NULL)",
                params![account, ctx.now],
            )?;
            ctx.tx.execute(
                "DELETE FROM repo_access WHERE account_id=?1 AND seen_at < ?2 AND affiliation != 'participant'",
                params![account, ctx.now],
            )?;
            ctx.tx.execute(
                "DELETE FROM repo_access WHERE account_id=?1 AND affiliation='participant'
                   AND NOT EXISTS (SELECT 1 FROM items i WHERE i.repo_id = repo_access.repo_id
                                   AND i.involves != 0 AND i.deleted_at IS NULL)",
                [account],
            )?;
            ctx.tx.execute(
                "UPDATE repos SET present=0, absent_since=COALESCE(absent_since, ?1)
                 WHERE manual=0 AND host=?2 AND NOT EXISTS (SELECT 1 FROM repo_access a WHERE a.repo_id=repos.id)",
                params![ctx.now, host],
            )?;
            settle_replaced(ctx)?;
            ctx.tx.execute(
                "DELETE FROM repos WHERE present=0 AND absent_since IS NOT NULL AND absent_since < ?1",
                [ctx.now - 7 * 86_400_000],
            )?;
            reassign_sync_accounts(ctx)?;
            let outside = ctx.settings.outside_only_mine;
            refresh_scopes(ctx, outside)?;
            ctx.counts_dirty_all();
            Ok(seen.len())
        })
        .await
    }

    pub async fn add_manual_repo(
        &self,
        account: AccountId,
        host: String,
        repo: RemoteRepo,
    ) -> StoreResult<RepoId> {
        self.write(ChangeReason::Local, move |ctx| {
            let (id, _) = upsert_repo(ctx, &host, &repo, true)?;
            ctx.tx.execute(
                "INSERT INTO repo_access(repo_id, account_id, affiliation, permission, seen_at)
                 VALUES(?1,?2,'manual',?3,?4)
                 ON CONFLICT(repo_id, account_id) DO NOTHING",
                params![id, account, repo.viewer_permission.map(|p| p.as_str()), ctx.now],
            )?;
            ctx.tx.execute("UPDATE repos SET excluded=0 WHERE id=?1", [id])?;
            reassign_sync_accounts(ctx)?;
            let outside = ctx.settings.outside_only_mine;
            refresh_scopes(ctx, outside)?;
            ctx.touch_repo(id);
            Ok(id)
        })
        .await
    }

    pub async fn update_repo(&self, id: RepoId, patch: RepoPatch) -> StoreResult<Repo> {
        self.write(ChangeReason::Local, move |ctx| {
            if let Some(v) = patch.pinned {
                ctx.tx.execute("UPDATE repos SET pinned=?2 WHERE id=?1", params![id, v])?;
            }
            if let Some(v) = patch.muted {
                ctx.tx.execute("UPDATE repos SET muted=?2 WHERE id=?1", params![id, v])?;
            }
            if let Some(v) = patch.excluded {
                ctx.tx.execute("UPDATE repos SET excluded=?2 WHERE id=?1", params![id, v])?;
            }
            if let Some(v) = patch.hue {
                let hue = (v >= 0).then_some(v.rem_euclid(360));
                ctx.tx.execute("UPDATE repos SET hue=?2 WHERE id=?1", params![id, hue])?;
            }
            if let Some(scope) = patch.scope {
                ctx.tx.execute("UPDATE repos SET scope=?2 WHERE id=?1", params![id, scope.as_db()])?;
                let outside = ctx.settings.outside_only_mine;
                refresh_scopes(ctx, outside)?;
            }
            ctx.touch_repo(id);
            Ok(())
        })
        .await?;
        self.repo(id).await
    }

    pub async fn remove_repo(&self, id: RepoId) -> StoreResult<()> {
        self.write(ChangeReason::Local, move |ctx| {
            let manual: bool = ctx
                .tx
                .query_row("SELECT manual FROM repos WHERE id=?1", [id], |r| r.get(0))
                .optional()?
                .unwrap_or(false);
            let accessible: i64 = ctx.tx.query_row(
                "SELECT COUNT(*) FROM repo_access WHERE repo_id=?1 AND affiliation != 'manual'",
                [id],
                |r| r.get(0),
            )?;
            if manual && accessible == 0 {
                ctx.tx.execute("DELETE FROM repos WHERE id=?1", [id])?;
            } else {
                ctx.tx.execute("UPDATE repos SET excluded=1, manual=0 WHERE id=?1", [id])?;
            }
            ctx.touch_repo(id);
            Ok(())
        })
        .await
    }

    pub async fn sync_repos(&self, account: AccountId) -> StoreResult<Vec<SyncRepo>> {
        self.read(move |c| {
            let mut stmt = c.prepare(
                "SELECT r.id, r.node_id, r.host, r.owner || '/' || r.name, r.has_issues, r.pinned,
                        s.issues_wm, s.prs_wm, s.probe_issue_top, s.probe_pr_top, s.remote_open_issues,
                        s.remote_open_prs, s.import_state, s.last_reconcile_at, s.backfill_window,
                        s.backfill_issue_cursor, s.backfill_pr_cursor, s.backfill_done_at, s.consecutive_errors,
                        (SELECT COUNT(*) FROM items i WHERE i.repo_id=r.id AND i.kind='issue' AND i.state='open' AND i.deleted_at IS NULL),
                        (SELECT COUNT(*) FROM items i WHERE i.repo_id=r.id AND i.kind='pr' AND i.state='open' AND i.deleted_at IS NULL)
                 FROM repos r JOIN repo_sync s ON s.repo_id = r.id
                 WHERE r.sync_account_id = ?1 AND r.present = 1 AND r.excluded = 0 AND r.only_mine = 0
                 ORDER BY r.pinned DESC, r.pushed_at DESC",
            )?;
            let rows = stmt
                .query_map([account], |r| {
                    Ok(SyncRepo {
                        id: r.get(0)?,
                        node_id: r.get(1)?,
                        host: r.get(2)?,
                        full_name: r.get(3)?,
                        has_issues: r.get(4)?,
                        pinned: r.get(5)?,
                        issues_wm: r.get(6)?,
                        prs_wm: r.get(7)?,
                        probe_issue_top: r.get(8)?,
                        probe_pr_top: r.get(9)?,
                        remote_open_issues: r.get(10)?,
                        remote_open_prs: r.get(11)?,
                        import_state: r.get(12)?,
                        last_reconcile_at: r.get(13)?,
                        backfill_window: r.get(14)?,
                        backfill_issue_cursor: r.get(15)?,
                        backfill_pr_cursor: r.get(16)?,
                        backfill_done_at: r.get(17)?,
                        consecutive_errors: r.get(18)?,
                        local_open_issues: r.get(19)?,
                        local_open_prs: r.get(20)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
        .await
    }

    pub async fn record_probe(&self, results: Vec<(RepoId, ProbeResult)>) -> StoreResult<()> {
        self.raw_write(move |c| {
            let tx = c.transaction()?;
            {
                let mut stmt = tx.prepare(
                    "UPDATE repo_sync SET probe_issue_top=?2, probe_pr_top=?3, remote_open_issues=?4,
                        remote_open_prs=?5, last_probe_at=?6 WHERE repo_id=?1",
                )?;
                let mut repo_stmt = tx.prepare(
                    "UPDATE repos SET pushed_at=COALESCE(?2, pushed_at), is_archived=?3 WHERE id=?1",
                )?;
                let now = crate::now_ms();
                for (id, p) in &results {
                    stmt.execute(params![id, p.issue_top, p.pr_top, p.open_issues, p.open_prs, now])?;
                    repo_stmt.execute(params![id, p.pushed_at, p.archived])?;
                    if let Some(full) = &p.full_name
                        && let Some((owner, name)) = full.split_once('/')
                    {
                        rename_repo(&tx, *id, owner, name)?;
                    }
                }
            }
            tx.commit()?;
            Ok(())
        })
        .await
    }

    pub async fn record_repo_error(
        &self,
        id: RepoId,
        message: Option<String>,
        status: Option<&'static str>,
    ) -> StoreResult<()> {
        self.raw_write(move |c| {
            match &message {
                Some(m) => c.execute(
                    "UPDATE repo_sync SET consecutive_errors=consecutive_errors+1, last_error=?2 WHERE repo_id=?1",
                    params![id, m],
                )?,
                None => c.execute(
                    "UPDATE repo_sync SET consecutive_errors=0, last_error=NULL WHERE repo_id=?1",
                    [id],
                )?,
            };
            if let Some(status) = status {
                c.execute("UPDATE repos SET status=?2, status_detail=?3 WHERE id=?1", params![id, status, message])?;
            }
            Ok(())
        })
        .await
    }

    pub async fn set_watermarks(
        &self,
        id: RepoId,
        issues: Option<i64>,
        prs: Option<i64>,
        import_state: Option<&'static str>,
    ) -> StoreResult<()> {
        self.raw_write(move |c| {
            c.execute(
                "UPDATE repo_sync SET issues_wm=COALESCE(?2, issues_wm), prs_wm=COALESCE(?3, prs_wm),
                    import_state=COALESCE(?4, import_state), last_fetch_at=?5 WHERE repo_id=?1",
                params![id, issues, prs, import_state, crate::now_ms()],
            )?;
            Ok(())
        })
        .await
    }

    pub async fn set_reconciled(&self, id: RepoId) -> StoreResult<()> {
        self.raw_write(move |c| {
            c.execute(
                "UPDATE repo_sync SET last_reconcile_at=?2 WHERE repo_id=?1",
                params![id, crate::now_ms()],
            )?;
            Ok(())
        })
        .await
    }

    pub async fn set_backfill(
        &self,
        id: RepoId,
        window: Option<String>,
        issue_cursor: Option<Option<String>>,
        pr_cursor: Option<Option<String>>,
        done: bool,
    ) -> StoreResult<()> {
        self.raw_write(move |c| {
            if let Some(w) = window {
                c.execute(
                    "UPDATE repo_sync SET backfill_window=?2, backfill_issue_cursor=NULL, backfill_pr_cursor=NULL,
                        backfill_done_at=NULL WHERE repo_id=?1",
                    params![id, w],
                )?;
            }
            if let Some(cur) = issue_cursor {
                c.execute("UPDATE repo_sync SET backfill_issue_cursor=?2 WHERE repo_id=?1", params![id, cur])?;
            }
            if let Some(cur) = pr_cursor {
                c.execute("UPDATE repo_sync SET backfill_pr_cursor=?2 WHERE repo_id=?1", params![id, cur])?;
            }
            if done {
                c.execute("UPDATE repo_sync SET backfill_done_at=?2 WHERE repo_id=?1", params![id, crate::now_ms()])?;
            }
            Ok(())
        })
        .await
    }

    pub async fn reset_backfill(&self) -> StoreResult<()> {
        self.raw_write(|c| {
            c.execute(
                "UPDATE repo_sync SET backfill_window=NULL, backfill_issue_cursor=NULL, backfill_pr_cursor=NULL,
                    backfill_done_at=NULL",
                [],
            )?;
            Ok(())
        })
        .await
    }

    pub async fn local_open_nodes(&self, repo: RepoId) -> StoreResult<Vec<(i64, String)>> {
        self.read(move |c| {
            let mut stmt = c.prepare(
                "SELECT id, node_id FROM items WHERE repo_id=?1 AND state='open' AND deleted_at IS NULL",
            )?;
            let rows =
                stmt.query_map([repo], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
        .await
    }

    pub async fn labels(&self, repo: RepoId) -> StoreResult<Vec<Label>> {
        self.read(move |c| {
            let mut stmt = c.prepare(
                "SELECT name, color, description FROM labels WHERE repo_id=?1 ORDER BY lower(name)",
            )?;
            let rows = stmt
                .query_map([repo], |r| {
                    Ok(Label { name: r.get(0)?, color: r.get(1)?, description: r.get(2)? })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
        .await
    }

    pub async fn labels_synced_at(&self, repo: RepoId) -> StoreResult<Option<i64>> {
        self.read(move |c| {
            Ok(c.query_row("SELECT labels_synced_at FROM repo_sync WHERE repo_id=?1", [repo], |r| r.get(0))
                .optional()?
                .flatten())
        })
        .await
    }

    pub async fn label_node_ids(
        &self,
        repo: RepoId,
        names: Vec<String>,
    ) -> StoreResult<Vec<(String, Option<String>)>> {
        self.read(move |c| {
            let mut out = Vec::new();
            for name in names {
                let node: Option<Option<String>> = c
                    .query_row(
                        "SELECT node_id FROM labels WHERE repo_id=?1 AND name=?2 COLLATE NOCASE",
                        params![repo, name],
                        |r| r.get(0),
                    )
                    .optional()?;
                out.push((name, node.flatten()));
            }
            Ok(out)
        })
        .await
    }

    pub async fn replace_labels(&self, repo: RepoId, labels: Vec<RemoteLabel>) -> StoreResult<()> {
        self.write(ChangeReason::Sync, move |ctx| {
            for l in &labels {
                upsert_label(ctx, repo, l)?;
            }
            let names: Vec<String> = labels.iter().map(|l| l.name.to_lowercase()).collect();
            let keep = crate::text_array(&names);
            ctx.tx.execute(
                "DELETE FROM labels WHERE repo_id=?1 AND lower(name) NOT IN rarray(?2)
                 AND NOT EXISTS (SELECT 1 FROM item_labels il WHERE il.label_id = labels.id)",
                params![repo, keep],
            )?;
            ctx.tx.execute(
                "UPDATE repo_sync SET labels_synced_at=?2 WHERE repo_id=?1",
                params![repo, ctx.now],
            )?;
            Ok(())
        })
        .await
    }

    pub async fn put_label(
        &self,
        repo: RepoId,
        label: RemoteLabel,
        previous: Option<String>,
    ) -> StoreResult<()> {
        self.write(ChangeReason::Local, move |ctx| {
            if let Some(prev) = previous {
                ctx.tx.execute(
                    "UPDATE labels SET name=?3, color=?4, description=?5 WHERE repo_id=?1 AND name=?2 COLLATE NOCASE",
                    params![repo, prev, label.name, label.color, label.description],
                )?;
                let ids = items_with_label(&ctx.tx, repo, &label.name)?;
                ctx.touch_many(&ids);
            } else {
                upsert_label(ctx, repo, &label)?;
            }
            Ok(())
        })
        .await
    }

    pub async fn delete_label(&self, repo: RepoId, name: String) -> StoreResult<()> {
        self.write(ChangeReason::Local, move |ctx| {
            let ids = items_with_label(&ctx.tx, repo, &name)?;
            ctx.tx.execute(
                "DELETE FROM labels WHERE repo_id=?1 AND name=?2 COLLATE NOCASE",
                params![repo, name],
            )?;
            ctx.touch_many(&ids);
            Ok(())
        })
        .await
    }

    pub async fn milestones(&self, repo: RepoId) -> StoreResult<Vec<Milestone>> {
        self.read(move |c| {
            let mut stmt = c.prepare(
                "SELECT node_id, number, title, state, due_on, description, open_count, closed_count
                 FROM milestones WHERE repo_id=?1 ORDER BY state='closed', due_on IS NULL, due_on, number DESC",
            )?;
            let rows = stmt
                .query_map([repo], |r| {
                    Ok(Milestone {
                        id: r.get(0)?,
                        number: r.get(1)?,
                        title: r.get(2)?,
                        state: if r.get::<_, String>(3)? == "closed" { MilestoneState::Closed } else { MilestoneState::Open },
                        due_on: r.get(4)?,
                        description: r.get(5)?,
                        open_count: r.get(6)?,
                        closed_count: r.get(7)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
        .await
    }

    pub async fn replace_milestones(
        &self,
        repo: RepoId,
        milestones: Vec<RemoteMilestone>,
    ) -> StoreResult<()> {
        self.write(ChangeReason::Sync, move |ctx| {
            for m in &milestones {
                upsert_milestone(ctx, repo, m)?;
            }
            Ok(())
        })
        .await
    }
}

fn items_with_label(c: &Connection, repo: RepoId, name: &str) -> StoreResult<Vec<i64>> {
    let mut stmt = c.prepare(
        "SELECT il.item_id FROM item_labels il JOIN labels l ON l.id = il.label_id
         WHERE l.repo_id=?1 AND l.name=?2 COLLATE NOCASE",
    )?;
    let ids = stmt.query_map(params![repo, name], |r| r.get(0))?.collect::<Result<Vec<_>, _>>()?;
    Ok(ids)
}

pub fn upsert_label(ctx: &mut WriteCtx<'_>, repo: RepoId, l: &RemoteLabel) -> StoreResult<i64> {
    let id = ctx.tx.query_row(
        "INSERT INTO labels(repo_id, node_id, name, color, description) VALUES(?1,?2,?3,?4,?5)
         ON CONFLICT(repo_id, name) DO UPDATE SET node_id=COALESCE(excluded.node_id, labels.node_id),
            color=excluded.color, description=COALESCE(excluded.description, labels.description)
         RETURNING id",
        params![repo, l.node_id, l.name, l.color.trim_start_matches('#').to_lowercase(), l.description],
        |r| r.get(0),
    )?;
    Ok(id)
}

pub fn upsert_milestone(ctx: &mut WriteCtx<'_>, repo: RepoId, m: &RemoteMilestone) -> StoreResult<i64> {
    let id = ctx.tx.query_row(
        "INSERT INTO milestones(repo_id, node_id, number, title, state, description, due_on, open_count, closed_count)
         VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)
         ON CONFLICT(repo_id, number) DO UPDATE SET node_id=excluded.node_id, title=excluded.title,
            state=excluded.state, description=COALESCE(excluded.description, milestones.description),
            due_on=excluded.due_on,
            open_count=CASE WHEN excluded.open_count >= 0 THEN excluded.open_count ELSE milestones.open_count END,
            closed_count=CASE WHEN excluded.closed_count >= 0 THEN excluded.closed_count ELSE milestones.closed_count END
         RETURNING id",
        params![
            repo,
            m.node_id,
            m.number,
            m.title,
            m.state.to_lowercase(),
            m.description,
            m.due_on,
            m.open_count,
            m.closed_count
        ],
        |r| r.get(0),
    )?;
    Ok(id)
}
