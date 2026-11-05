use rusqlite::Connection;

use crate::error::Result;

const MIGRATIONS: &[&str] = &[
    r#"
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS repos (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  full_name TEXT NOT NULL,
  description TEXT,
  url TEXT NOT NULL,
  is_private INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  is_fork INTEGER NOT NULL DEFAULT 0,
  has_issues INTEGER NOT NULL DEFAULT 1,
  affiliation TEXT NOT NULL,
  viewer_permission TEXT,
  pushed_at TEXT,
  open_issue_count INTEGER NOT NULL DEFAULT 0,
  pinned INTEGER NOT NULL DEFAULT 0,
  muted INTEGER NOT NULL DEFAULT 0,
  excluded INTEGER NOT NULL DEFAULT 0,
  present INTEGER NOT NULL DEFAULT 1,
  last_swept_at TEXT,
  last_full_sweep_at TEXT,
  discovered_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS repos_full_name ON repos(full_name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS issues (
  id TEXT PRIMARY KEY,
  repo_id TEXT NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  state TEXT NOT NULL,
  state_reason TEXT,
  url TEXT NOT NULL,
  author_login TEXT,
  author_avatar TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  closed_at TEXT,
  body_text TEXT NOT NULL DEFAULT '',
  locked INTEGER NOT NULL DEFAULT 0,
  milestone TEXT,
  comment_count INTEGER NOT NULL DEFAULT 0,
  reaction_count INTEGER NOT NULL DEFAULT 0,
  last_comment_author TEXT,
  last_comment_at TEXT,
  last_comment_text TEXT NOT NULL DEFAULT '',
  labels_json TEXT NOT NULL DEFAULT '[]',
  assignees_json TEXT NOT NULL DEFAULT '[]',
  first_seen_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS issues_repo ON issues(repo_id);
CREATE INDEX IF NOT EXISTS issues_updated ON issues(updated_at DESC);
CREATE INDEX IF NOT EXISTS issues_state ON issues(state);

CREATE TABLE IF NOT EXISTS issue_labels (
  issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  PRIMARY KEY (issue_id, name)
);
CREATE INDEX IF NOT EXISTS issue_labels_name ON issue_labels(name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS issue_assignees (
  issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  login TEXT NOT NULL,
  PRIMARY KEY (issue_id, login)
);
CREATE INDEX IF NOT EXISTS issue_assignees_login ON issue_assignees(login COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS read_state (
  issue_id TEXT PRIMARY KEY REFERENCES issues(id) ON DELETE CASCADE,
  seen_updated_at TEXT NOT NULL,
  seen_comment_count INTEGER NOT NULL,
  seen_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS snoozes (
  issue_id TEXT PRIMARY KEY REFERENCES issues(id) ON DELETE CASCADE,
  until TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS details (
  issue_id TEXT PRIMARY KEY REFERENCES issues(id) ON DELETE CASCADE,
  json TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  issue_id TEXT NOT NULL,
  repo_full_name TEXT NOT NULL,
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  actor TEXT,
  at TEXT NOT NULL,
  mentions_viewer INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS events_at ON events(at DESC);

CREATE TABLE IF NOT EXISTS saved_views (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  query TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT 'spark',
  position INTEGER NOT NULL DEFAULT 0
);

CREATE VIRTUAL TABLE IF NOT EXISTS issues_fts USING fts5(
  title, body_text, last_comment_text,
  content='issues', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER IF NOT EXISTS issues_ai AFTER INSERT ON issues BEGIN
  INSERT INTO issues_fts(rowid, title, body_text, last_comment_text)
  VALUES (new.rowid, new.title, new.body_text, new.last_comment_text);
END;

CREATE TRIGGER IF NOT EXISTS issues_ad AFTER DELETE ON issues BEGIN
  INSERT INTO issues_fts(issues_fts, rowid, title, body_text, last_comment_text)
  VALUES ('delete', old.rowid, old.title, old.body_text, old.last_comment_text);
END;

CREATE TRIGGER IF NOT EXISTS issues_au AFTER UPDATE OF title, body_text, last_comment_text ON issues BEGIN
  INSERT INTO issues_fts(issues_fts, rowid, title, body_text, last_comment_text)
  VALUES ('delete', old.rowid, old.title, old.body_text, old.last_comment_text);
  INSERT INTO issues_fts(rowid, title, body_text, last_comment_text)
  VALUES (new.rowid, new.title, new.body_text, new.last_comment_text);
END;
"#,
    r#"
ALTER TABLE repos ADD COLUMN history_cursor TEXT;
ALTER TABLE repos ADD COLUMN history_window TEXT;
ALTER TABLE repos ADD COLUMN history_done_at TEXT;
ALTER TABLE issues ADD COLUMN mentioned INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS issues_closed_at ON issues(closed_at DESC);
CREATE INDEX IF NOT EXISTS issues_mentioned ON issues(mentioned);
"#,
];

pub fn migrate(conn: &Connection) -> Result<()> {
    let version: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    for (index, sql) in MIGRATIONS.iter().enumerate() {
        let target = index as i64 + 1;
        if version < target {
            conn.execute_batch(&format!("BEGIN; {sql} PRAGMA user_version = {target}; COMMIT;"))?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn upgrades_a_v1_database_in_place() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(&format!("BEGIN; {} PRAGMA user_version = 1; COMMIT;", MIGRATIONS[0])).unwrap();
        conn.execute(
            "INSERT INTO repos (id, owner, name, full_name, url, affiliation, discovered_at) VALUES ('R1', 'o', 'n', 'o/n', 'u', 'owner', 'now')",
            [],
        )
        .unwrap();
        migrate(&conn).unwrap();
        let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(version, MIGRATIONS.len() as i64);
        let window: Option<String> =
            conn.query_row("SELECT history_window FROM repos WHERE id = 'R1'", [], |r| r.get(0)).unwrap();
        assert!(window.is_none());
        conn.execute(
            "INSERT INTO issues (id, repo_id, number, title, state, url, created_at, updated_at, first_seen_at) VALUES ('I1', 'R1', 1, 't', 'OPEN', 'u', 'a', 'a', 'a')",
            [],
        )
        .unwrap();
        let mentioned: i64 =
            conn.query_row("SELECT mentioned FROM issues WHERE id = 'I1'", [], |r| r.get(0)).unwrap();
        assert_eq!(mentioned, 0);
        migrate(&conn).unwrap();
    }
}
