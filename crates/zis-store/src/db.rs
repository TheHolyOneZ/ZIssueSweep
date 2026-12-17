use std::{
    collections::{BTreeSet, HashMap},
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex, RwLock,
        atomic::{AtomicU64, Ordering},
        mpsc as std_mpsc,
    },
    thread,
};

use rusqlite::{Connection, OpenFlags, OptionalExtension, Transaction};
use tokio::sync::{Semaphore, broadcast, oneshot};
use zis_model::{AccountId, ApiError, Change, ChangeReason, ItemId, Millis, RepoId};

use crate::now_ms;

const MIGRATIONS: &[&str] = &[
    include_str!("schema.sql"),
    include_str!("plan.sql"),
    include_str!("reporter.sql"),
    include_str!("access.sql"),
    include_str!("own_comments.sql"),
];

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("database error: {0}")]
    Sql(#[from] rusqlite::Error),
    #[error("{0}")]
    Json(#[from] serde_json::Error),
    #[error("not found: {0}")]
    NotFound(String),
    #[error("{0}")]
    Invalid(String),
    #[error("the account was signed out while this ran")]
    StaleEpoch,
    #[error("the database is closed")]
    Closed,
    #[error("this database was written by a newer version of ZIssueSweep")]
    TooNew,
}

impl From<StoreError> for ApiError {
    fn from(e: StoreError) -> Self {
        match e {
            StoreError::NotFound(m) => ApiError::not_found(m),
            StoreError::Invalid(m) => ApiError::validation(m),
            StoreError::StaleEpoch => ApiError::new(zis_model::ErrorKind::Cancelled, e.to_string()),
            other => ApiError::db(other.to_string()),
        }
    }
}

pub type StoreResult<T> = Result<T, StoreError>;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Domain {
    Repos,
    Accounts,
    Settings,
    Views,
    Boards,
    Snippets,
    Rules,
    Outbox,
}

#[derive(Debug, Clone)]
pub struct ChangeSet {
    pub seq: u64,
    pub reason: ChangeReason,
    pub upserted: Vec<ItemId>,
    pub removed: Vec<ItemId>,
    pub details: Vec<ItemId>,
    pub repos: Vec<RepoId>,
    pub domains: Vec<Domain>,
    pub counts_dirty: bool,
    pub changes: Vec<Change>,
}

#[derive(Debug, Clone, Default)]
pub struct MeSet {
    pub logins: HashMap<String, Vec<String>>,
}

impl MeSet {
    pub fn is_me(&self, host: &str, login: &str) -> bool {
        self.logins.get(host).is_some_and(|ls| ls.iter().any(|l| l.eq_ignore_ascii_case(login)))
    }

    pub fn for_host(&self, host: &str) -> &[String] {
        self.logins.get(host).map(Vec::as_slice).unwrap_or(&[])
    }

    pub fn all(&self) -> impl Iterator<Item = (&str, &str)> {
        self.logins.iter().flat_map(|(h, ls)| ls.iter().map(move |l| (h.as_str(), l.as_str())))
    }
}

pub struct WriteCtx<'c> {
    pub tx: Transaction<'c>,
    pub now: Millis,
    pub me: Arc<MeSet>,
    pub settings: Arc<zis_model::Settings>,
    upserted: BTreeSet<ItemId>,
    removed: BTreeSet<ItemId>,
    details: BTreeSet<ItemId>,
    repos: BTreeSet<RepoId>,
    domains: Vec<Domain>,
    counts_dirty: bool,
    changes: Vec<Change>,
    epochs: Arc<Mutex<HashMap<AccountId, u64>>>,
}

impl WriteCtx<'_> {
    pub fn guard(&self, account: AccountId, epoch: u64) -> StoreResult<()> {
        let current = self.epochs.lock().map(|m| m.get(&account).copied().unwrap_or(0)).unwrap_or(0);
        if current == epoch { Ok(()) } else { Err(StoreError::StaleEpoch) }
    }

    pub fn touch(&mut self, id: ItemId) {
        self.upserted.insert(id);
        self.counts_dirty = true;
    }

    pub fn touch_many(&mut self, ids: &[ItemId]) {
        self.upserted.extend(ids.iter().copied());
        self.counts_dirty = true;
    }

    pub fn touch_detail(&mut self, id: ItemId) {
        self.details.insert(id);
        self.upserted.insert(id);
    }

    pub fn remove(&mut self, id: ItemId) {
        self.removed.insert(id);
        self.counts_dirty = true;
    }

    pub fn touch_repo(&mut self, id: RepoId) {
        self.repos.insert(id);
        self.dirty(Domain::Repos);
    }

    pub fn dirty(&mut self, d: Domain) {
        if !self.domains.contains(&d) {
            self.domains.push(d);
        }
        if matches!(d, Domain::Repos | Domain::Views | Domain::Settings) {
            self.counts_dirty = true;
        }
    }

    pub fn change(&mut self, c: Change) {
        self.changes.push(c);
    }

    pub fn changes(&self) -> &[Change] {
        &self.changes
    }
}

type WriteJob = Box<dyn FnOnce(&mut Connection) + Send>;

struct Inner {
    path: PathBuf,
    writer: Mutex<Option<std_mpsc::Sender<WriteJob>>>,
    readers: Mutex<Vec<Connection>>,
    permits: Semaphore,
    tx: broadcast::Sender<Arc<ChangeSet>>,
    seq: AtomicU64,
    me: RwLock<Arc<MeSet>>,
    settings: RwLock<Arc<zis_model::Settings>>,
    epochs: Arc<Mutex<HashMap<AccountId, u64>>>,
}

#[derive(Clone)]
pub struct Store(Arc<Inner>);

fn configure(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON;
         PRAGMA busy_timeout=5000; PRAGMA temp_store=MEMORY; PRAGMA cache_size=-32000;",
    )?;
    rusqlite::vtab::array::load_module(conn)?;
    Ok(())
}

fn migrate(conn: &mut Connection) -> StoreResult<()> {
    let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    let target = MIGRATIONS.len() as i64;
    if version > target {
        return Err(StoreError::TooNew);
    }
    for (index, sql) in MIGRATIONS.iter().enumerate().skip(version as usize) {
        let tx = conn.transaction()?;
        tx.execute_batch(sql)?;
        tx.pragma_update(None, "user_version", index as i64 + 1)?;
        tx.commit()?;
    }
    Ok(())
}

const TEXT_VERSION: &str = "2";

fn rederive_text(conn: &mut Connection) -> StoreResult<()> {
    if crate::settings::kv_get(conn, "text_version")?.as_deref() == Some(TEXT_VERSION) {
        return Ok(());
    }
    let tx = conn.transaction()?;
    {
        let rows: Vec<(i64, String, String)> = tx
            .prepare("SELECT id, title, body FROM items")?
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
            .collect::<Result<_, _>>()?;
        let mut last =
            tx.prepare("SELECT body FROM comments WHERE item_id=?1 ORDER BY created_at DESC LIMIT 1")?;
        let mut all = tx.prepare("SELECT body FROM comments WHERE item_id=?1 ORDER BY created_at")?;
        for (id, title, body) in rows {
            let text = crate::markdown_to_text(&body);
            match last.query_row([id], |r| r.get::<_, String>(0)).optional()? {
                Some(c) => tx.execute(
                    "UPDATE items SET body_text=?2, last_comment_text=?3 WHERE id=?1",
                    rusqlite::params![id, text, crate::snippet(&crate::markdown_to_text(&c), 600)],
                )?,
                None => {
                    tx.execute("UPDATE items SET body_text=?2 WHERE id=?1", rusqlite::params![id, text])?
                }
            };
            let mut comments = String::new();
            for c in all.query_map([id], |r| r.get::<_, String>(0))? {
                if comments.len() > 256 * 1024 {
                    break;
                }
                comments.push_str(&crate::markdown_to_text(&c?));
                comments.push('\n');
            }
            tx.execute("DELETE FROM items_fts WHERE rowid=?1", [id])?;
            tx.execute(
                "INSERT INTO items_fts(rowid, title, body, comments) VALUES(?1,?2,?3,?4)",
                rusqlite::params![id, title, text, comments],
            )?;
        }
    }
    crate::settings::kv_set(&tx, "text_version", TEXT_VERSION)?;
    tx.commit()?;
    Ok(())
}

impl Store {
    pub fn open(path: impl AsRef<Path>) -> StoreResult<Store> {
        let path = path.as_ref().to_path_buf();
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| StoreError::Invalid(e.to_string()))?;
        }
        let mut conn = Connection::open(&path)?;
        configure(&conn)?;
        conn.execute_batch("PRAGMA auto_vacuum=INCREMENTAL;")?;
        migrate(&mut conn)?;
        rederive_text(&mut conn)?;

        let settings = crate::settings::load(&conn).unwrap_or_default();
        {
            let tx = conn.transaction()?;
            crate::recompute_scopes(&tx, settings.outside_only_mine)?;
            tx.commit()?;
        }
        let mut readers = Vec::new();
        for _ in 0..4 {
            let r = Connection::open_with_flags(
                &path,
                OpenFlags::SQLITE_OPEN_READ_ONLY
                    | OpenFlags::SQLITE_OPEN_NO_MUTEX
                    | OpenFlags::SQLITE_OPEN_URI,
            )?;
            r.execute_batch("PRAGMA busy_timeout=5000; PRAGMA query_only=1; PRAGMA cache_size=-16000;")?;
            rusqlite::vtab::array::load_module(&r)?;
            readers.push(r);
        }

        let (wtx, wrx) = std_mpsc::channel::<WriteJob>();
        thread::Builder::new()
            .name("zis-store-writer".into())
            .spawn(move || {
                let mut conn = conn;
                while let Ok(job) = wrx.recv() {
                    job(&mut conn);
                }
            })
            .map_err(|e| StoreError::Invalid(e.to_string()))?;

        let (tx, _) = broadcast::channel(256);
        let store = Store(Arc::new(Inner {
            path,
            writer: Mutex::new(Some(wtx)),
            readers: Mutex::new(readers),
            permits: Semaphore::new(4),
            tx,
            seq: AtomicU64::new(0),
            me: RwLock::new(Arc::new(MeSet::default())),
            settings: RwLock::new(Arc::new(settings)),
            epochs: Arc::new(Mutex::new(HashMap::new())),
        }));
        Ok(store)
    }

    pub fn path(&self) -> &Path {
        &self.0.path
    }

    pub fn subscribe(&self) -> broadcast::Receiver<Arc<ChangeSet>> {
        self.0.tx.subscribe()
    }

    pub fn me(&self) -> Arc<MeSet> {
        self.0.me.read().map(|m| m.clone()).unwrap_or_default()
    }

    pub fn set_me(&self, me: MeSet) {
        if let Ok(mut w) = self.0.me.write() {
            *w = Arc::new(me);
        }
    }

    pub fn settings(&self) -> Arc<zis_model::Settings> {
        self.0.settings.read().map(|s| s.clone()).unwrap_or_default()
    }

    pub(crate) fn set_settings_cache(&self, s: zis_model::Settings) {
        if let Ok(mut w) = self.0.settings.write() {
            *w = Arc::new(s);
        }
    }

    pub fn epoch(&self, account: AccountId) -> u64 {
        self.0.epochs.lock().map(|m| m.get(&account).copied().unwrap_or(0)).unwrap_or(0)
    }

    pub fn bump_epoch(&self, account: AccountId) -> u64 {
        let mut m = self.0.epochs.lock().expect("epochs lock");
        let e = m.entry(account).or_insert(0);
        *e += 1;
        *e
    }

    pub async fn read<T, F>(&self, f: F) -> StoreResult<T>
    where
        T: Send + 'static,
        F: FnOnce(&Connection) -> StoreResult<T> + Send + 'static,
    {
        let _permit = self.0.permits.acquire().await.map_err(|_| StoreError::Closed)?;
        let inner = self.0.clone();
        tokio::task::spawn_blocking(move || {
            let conn =
                inner.readers.lock().map_err(|_| StoreError::Closed)?.pop().ok_or(StoreError::Closed)?;
            let out = f(&conn);
            if let Ok(mut pool) = inner.readers.lock() {
                pool.push(conn);
            }
            out
        })
        .await
        .map_err(|_| StoreError::Closed)?
    }

    pub fn read_blocking<T>(&self, f: impl FnOnce(&Connection) -> StoreResult<T>) -> StoreResult<T> {
        let conn = self.0.readers.lock().map_err(|_| StoreError::Closed)?.pop().ok_or(StoreError::Closed)?;
        let out = f(&conn);
        if let Ok(mut pool) = self.0.readers.lock() {
            pool.push(conn);
        }
        out
    }

    pub async fn write<T, F>(&self, reason: ChangeReason, f: F) -> StoreResult<T>
    where
        T: Send + 'static,
        F: FnOnce(&mut WriteCtx<'_>) -> StoreResult<T> + Send + 'static,
    {
        let (reply_tx, reply_rx) = oneshot::channel();
        let me = self.me();
        let settings = self.settings();
        let epochs = self.0.epochs.clone();
        let inner = self.0.clone();
        let job: WriteJob = Box::new(move |conn: &mut Connection| {
            let result = (|| {
                let tx = conn.transaction()?;
                let mut ctx = WriteCtx {
                    tx,
                    now: now_ms(),
                    me,
                    settings,
                    upserted: BTreeSet::new(),
                    removed: BTreeSet::new(),
                    details: BTreeSet::new(),
                    repos: BTreeSet::new(),
                    domains: Vec::new(),
                    counts_dirty: false,
                    changes: Vec::new(),
                    epochs,
                };
                let value = f(&mut ctx)?;
                let WriteCtx {
                    tx, upserted, removed, details, repos, domains, counts_dirty, changes, ..
                } = ctx;
                tx.commit()?;
                Ok::<_, StoreError>((
                    value,
                    upserted,
                    removed,
                    details,
                    repos,
                    domains,
                    counts_dirty,
                    changes,
                ))
            })();
            let reply = match result {
                Ok((value, upserted, removed, details, repos, domains, counts_dirty, changes)) => {
                    let has_news = !upserted.is_empty()
                        || !removed.is_empty()
                        || !domains.is_empty()
                        || !changes.is_empty()
                        || !repos.is_empty();
                    if has_news {
                        let seq = inner.seq.fetch_add(1, Ordering::SeqCst) + 1;
                        let _ = inner.tx.send(Arc::new(ChangeSet {
                            seq,
                            reason,
                            upserted: upserted.into_iter().collect(),
                            removed: removed.into_iter().collect(),
                            details: details.into_iter().collect(),
                            repos: repos.into_iter().collect(),
                            domains,
                            counts_dirty,
                            changes,
                        }));
                    }
                    Ok(value)
                }
                Err(e) => Err(e),
            };
            let _ = reply_tx.send(reply);
        });
        {
            let guard = self.0.writer.lock().map_err(|_| StoreError::Closed)?;
            guard.as_ref().ok_or(StoreError::Closed)?.send(job).map_err(|_| StoreError::Closed)?;
        }
        reply_rx.await.map_err(|_| StoreError::Closed)?
    }

    pub async fn raw_write<T, F>(&self, f: F) -> StoreResult<T>
    where
        T: Send + 'static,
        F: FnOnce(&mut Connection) -> StoreResult<T> + Send + 'static,
    {
        let (reply_tx, reply_rx) = oneshot::channel();
        let job: WriteJob = Box::new(move |conn: &mut Connection| {
            let _ = reply_tx.send(f(conn));
        });
        {
            let guard = self.0.writer.lock().map_err(|_| StoreError::Closed)?;
            guard.as_ref().ok_or(StoreError::Closed)?.send(job).map_err(|_| StoreError::Closed)?;
        }
        reply_rx.await.map_err(|_| StoreError::Closed)?
    }
}
