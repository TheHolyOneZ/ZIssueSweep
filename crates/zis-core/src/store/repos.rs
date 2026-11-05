use rusqlite::{OptionalExtension, Row, params};

use super::{Store, iso_days_ago, now_iso};
use crate::error::{Error, Result};
use crate::github::types::GqlRepo;
use crate::models::{Affiliation, Repo};

#[derive(Debug, Clone)]
pub struct RepoRecord {
    pub id: String,
    pub owner: String,
    pub name: String,
    pub full_name: String,
    pub description: Option<String>,
    pub url: String,
    pub is_private: bool,
    pub is_archived: bool,
    pub is_fork: bool,
    pub has_issues: bool,
    pub affiliation: Affiliation,
    pub viewer_permission: Option<String>,
    pub pushed_at: Option<String>,
    pub open_issue_count: i64,
}

impl RepoRecord {
    pub fn from_gql(repo: GqlRepo, viewer: &str, fallback: Affiliation) -> Self {
        let affiliation = if repo.owner.login.eq_ignore_ascii_case(viewer) {
            Affiliation::Owner
        } else if fallback == Affiliation::Contributor || fallback == Affiliation::Manual {
            fallback
        } else if repo.owner.typename == "Organization" {
            Affiliation::Member
        } else {
            Affiliation::Collaborator
        };
        Self {
            id: repo.id,
            owner: repo.owner.login,
            name: repo.name,
            full_name: repo.name_with_owner,
            description: repo.description.filter(|d| !d.is_empty()),
            url: repo.url,
            is_private: repo.is_private,
            is_archived: repo.is_archived,
            is_fork: repo.is_fork,
            has_issues: repo.has_issues_enabled,
            affiliation,
            viewer_permission: repo.viewer_permission,
            pushed_at: repo.pushed_at,
            open_issue_count: repo.issues.total_count,
        }
    }
}

const REPO_COLUMNS: &str = "r.id, r.owner, r.name, r.full_name, r.description, r.url, r.is_private, r.is_archived, r.is_fork, r.has_issues, r.affiliation, r.viewer_permission, r.pushed_at, r.open_issue_count, r.pinned, r.muted, r.excluded, r.last_swept_at, r.history_done_at";

fn repo_from_row(row: &Row<'_>) -> rusqlite::Result<Repo> {
    Ok(Repo {
        id: row.get(0)?,
        owner: row.get(1)?,
        name: row.get(2)?,
        full_name: row.get(3)?,
        description: row.get(4)?,
        url: row.get(5)?,
        is_private: row.get(6)?,
        is_archived: row.get(7)?,
        is_fork: row.get(8)?,
        has_issues: row.get(9)?,
        affiliation: Affiliation::parse(&row.get::<_, String>(10)?),
        viewer_permission: row.get(11)?,
        pushed_at: row.get(12)?,
        open_issue_count: row.get(13)?,
        pinned: row.get(14)?,
        muted: row.get(15)?,
        excluded: row.get(16)?,
        last_swept_at: row.get(17)?,
        history: if row.get::<_, Option<String>>(18)?.is_some() { "done".into() } else { "pending".into() },
        cached_open: row.get(19)?,
        unread: row.get(20)?,
        cached_closed: row.get(21)?,
    })
}

pub(crate) const UNREAD_SQL: &str = "(rs.issue_id IS NULL OR i.comment_count > rs.seen_comment_count)";

impl Store {
    pub fn upsert_repos(&self, records: &[RepoRecord], replace_set: bool) -> Result<usize> {
        let now = now_iso();
        self.with_tx(|tx| {
            if replace_set {
                tx.execute("UPDATE repos SET present = 0 WHERE affiliation != 'manual'", [])?;
            }
            let mut stmt = tx.prepare(
                "INSERT INTO repos (id, owner, name, full_name, description, url, is_private, is_archived, is_fork, has_issues, affiliation, viewer_permission, pushed_at, open_issue_count, present, discovered_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, 1, ?15)
                 ON CONFLICT(id) DO UPDATE SET
                   owner = excluded.owner, name = excluded.name, full_name = excluded.full_name,
                   description = excluded.description, url = excluded.url, is_private = excluded.is_private,
                   is_archived = excluded.is_archived, is_fork = excluded.is_fork, has_issues = excluded.has_issues,
                   affiliation = CASE WHEN repos.affiliation = 'manual' AND excluded.affiliation = 'contributor' THEN repos.affiliation ELSE excluded.affiliation END,
                   viewer_permission = excluded.viewer_permission, pushed_at = excluded.pushed_at,
                   open_issue_count = excluded.open_issue_count, present = 1",
            )?;
            let mut count = 0;
            for r in records {
                tx.execute(
                    "DELETE FROM repos WHERE full_name = ?1 COLLATE NOCASE AND id != ?2",
                    params![r.full_name, r.id],
                )?;
                count += stmt.execute(params![
                    r.id,
                    r.owner,
                    r.name,
                    r.full_name,
                    r.description,
                    r.url,
                    r.is_private,
                    r.is_archived,
                    r.is_fork,
                    r.has_issues,
                    r.affiliation.as_str(),
                    r.viewer_permission,
                    r.pushed_at,
                    r.open_issue_count,
                    now,
                ])?;
            }
            Ok(count)
        })
    }

    pub fn list_repos(&self) -> Result<Vec<Repo>> {
        let now = now_iso();
        self.with(|conn| {
            let sql = format!(
                "SELECT {REPO_COLUMNS},
                   (SELECT COUNT(*) FROM issues i WHERE i.repo_id = r.id AND i.state = 'OPEN'),
                   (SELECT COUNT(*) FROM issues i
                      LEFT JOIN read_state rs ON rs.issue_id = i.id
                      LEFT JOIN snoozes sn ON sn.issue_id = i.id AND sn.until > ?1
                    WHERE i.repo_id = r.id AND sn.issue_id IS NULL AND {UNREAD_SQL}),
                   (SELECT COUNT(*) FROM issues i WHERE i.repo_id = r.id AND i.state = 'CLOSED')
                 FROM repos r
                 WHERE r.present = 1
                 ORDER BY r.pinned DESC, lower(r.owner), lower(r.name)"
            );
            let mut stmt = conn.prepare(&sql)?;
            let rows = stmt.query_map(params![now], repo_from_row)?;
            Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
        })
    }

    pub fn get_repo(&self, id: &str) -> Result<Repo> {
        let now = now_iso();
        self.with(|conn| {
            let sql = format!(
                "SELECT {REPO_COLUMNS},
                   (SELECT COUNT(*) FROM issues i WHERE i.repo_id = r.id AND i.state = 'OPEN'),
                   (SELECT COUNT(*) FROM issues i
                      LEFT JOIN read_state rs ON rs.issue_id = i.id
                      LEFT JOIN snoozes sn ON sn.issue_id = i.id AND sn.until > ?2
                    WHERE i.repo_id = r.id AND sn.issue_id IS NULL AND {UNREAD_SQL}),
                   (SELECT COUNT(*) FROM issues i WHERE i.repo_id = r.id AND i.state = 'CLOSED')
                 FROM repos r WHERE r.id = ?1"
            );
            conn.query_row(&sql, params![id, now], repo_from_row)
                .optional()?
                .ok_or_else(|| Error::NotFound(format!("repo {id}")))
        })
    }

    pub fn sweepable_repos(&self, include_archived: bool, include_forks: bool) -> Result<Vec<Repo>> {
        Ok(self
            .list_repos()?
            .into_iter()
            .filter(|r| r.has_issues && !r.excluded)
            .filter(|r| include_archived || !r.is_archived)
            .filter(|r| include_forks || !r.is_fork)
            .collect())
    }

    pub fn set_repo_flags(
        &self,
        id: &str,
        pinned: Option<bool>,
        muted: Option<bool>,
        excluded: Option<bool>,
    ) -> Result<()> {
        self.with(|conn| {
            if let Some(v) = pinned {
                conn.execute("UPDATE repos SET pinned = ?2 WHERE id = ?1", params![id, v])?;
            }
            if let Some(v) = muted {
                conn.execute("UPDATE repos SET muted = ?2 WHERE id = ?1", params![id, v])?;
            }
            if let Some(v) = excluded {
                conn.execute("UPDATE repos SET excluded = ?2 WHERE id = ?1", params![id, v])?;
            }
            Ok(())
        })
    }

    pub fn mark_repo_swept(&self, id: &str, at: &str, full: bool) -> Result<()> {
        self.with(|conn| {
            conn.execute(
                "UPDATE repos SET last_swept_at = ?2, last_full_sweep_at = CASE WHEN ?3 THEN ?2 ELSE last_full_sweep_at END WHERE id = ?1",
                params![id, at, full],
            )?;
            Ok(())
        })
    }

    pub fn repo_sweep_marks(&self, id: &str) -> Result<(Option<String>, Option<String>)> {
        self.with(|conn| {
            Ok(conn
                .query_row(
                    "SELECT last_swept_at, last_full_sweep_at FROM repos WHERE id = ?1",
                    params![id],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()?
                .unwrap_or((None, None)))
        })
    }

    pub fn remove_repo(&self, id: &str) -> Result<()> {
        self.with(|conn| {
            conn.execute("DELETE FROM repos WHERE id = ?1", params![id])?;
            Ok(())
        })
    }

    pub fn prepare_history(&self, window: &str) -> Result<Option<String>> {
        if self.meta_get("history_window")?.as_deref() != Some(window) {
            self.reset_history()?;
            self.meta_set("history_window", window)?;
            let since = match window {
                "90d" => Some(iso_days_ago(90)),
                "365d" => Some(iso_days_ago(365)),
                _ => None,
            };
            match since {
                Some(since) => self.meta_set("history_since", &since)?,
                None => self.meta_delete("history_since")?,
            }
        }
        self.meta_get("history_since")
    }

    pub fn reset_history(&self) -> Result<()> {
        self.with(|conn| {
            conn.execute(
                "UPDATE repos SET history_cursor = NULL, history_done_at = NULL, history_window = NULL",
                [],
            )?;
            conn.execute("DELETE FROM meta WHERE key IN ('history_window', 'history_since')", [])?;
            Ok(())
        })
    }

    pub fn history_pending(&self, repo_ids: &[String]) -> Result<Vec<(String, String, Option<String>)>> {
        let wanted: std::collections::HashSet<&str> = repo_ids.iter().map(String::as_str).collect();
        self.with(|conn| {
            let mut stmt = conn.prepare(
                "SELECT id, full_name, history_cursor FROM repos WHERE history_done_at IS NULL AND present = 1 AND excluded = 0 ORDER BY pinned DESC, pushed_at DESC",
            )?;
            let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?;
            Ok(rows
                .collect::<rusqlite::Result<Vec<(String, String, Option<String>)>>>()?
                .into_iter()
                .filter(|(id, _, _)| wanted.contains(id.as_str()))
                .collect())
        })
    }

    pub fn set_history_progress(&self, id: &str, cursor: Option<&str>, done: bool) -> Result<()> {
        let now = now_iso();
        self.with(|conn| {
            conn.execute(
                "UPDATE repos SET history_cursor = ?2, history_done_at = CASE WHEN ?3 THEN ?4 ELSE NULL END WHERE id = ?1",
                params![id, cursor, done, now],
            )?;
            Ok(())
        })
    }
}
