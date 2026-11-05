use rusqlite::{OptionalExtension, params};
use serde::Serialize;
use serde::de::DeserializeOwned;

use super::Store;
use crate::error::Result;
use crate::models::{RateLimit, SavedView, Settings, Viewer};

impl Store {
    pub fn meta_get(&self, key: &str) -> Result<Option<String>> {
        self.with(|conn| {
            Ok(conn
                .query_row("SELECT value FROM meta WHERE key = ?1", params![key], |row| row.get(0))
                .optional()?)
        })
    }

    pub fn meta_set(&self, key: &str, value: &str) -> Result<()> {
        self.with(|conn| {
            conn.execute(
                "INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![key, value],
            )?;
            Ok(())
        })
    }

    pub fn meta_delete(&self, key: &str) -> Result<()> {
        self.with(|conn| {
            conn.execute("DELETE FROM meta WHERE key = ?1", params![key])?;
            Ok(())
        })
    }

    fn meta_json<T: DeserializeOwned>(&self, key: &str) -> Result<Option<T>> {
        Ok(self.meta_get(key)?.and_then(|v| serde_json::from_str(&v).ok()))
    }

    fn meta_set_json<T: Serialize>(&self, key: &str, value: &T) -> Result<()> {
        self.meta_set(key, &serde_json::to_string(value)?)
    }

    pub fn viewer(&self) -> Result<Option<Viewer>> {
        self.meta_json("viewer")
    }

    pub fn set_viewer(&self, viewer: &Viewer) -> Result<()> {
        let previous = self.viewer()?;
        if previous.as_ref().is_some_and(|p| !p.login.eq_ignore_ascii_case(&viewer.login)) {
            self.reset_cache()?;
        }
        self.meta_set_json("viewer", viewer)
    }

    pub fn settings(&self) -> Result<Settings> {
        Ok(self.meta_json("settings")?.unwrap_or_default())
    }

    pub fn set_settings(&self, settings: &Settings) -> Result<()> {
        self.meta_set_json("settings", settings)
    }

    pub fn rate_limit(&self) -> Result<Option<RateLimit>> {
        self.meta_json("rate_limit")
    }

    pub fn set_rate_limit(&self, rate: &RateLimit) -> Result<()> {
        self.meta_set_json("rate_limit", rate)
    }

    pub fn reset_cache(&self) -> Result<()> {
        self.with(|conn| {
            conn.execute_batch(
                "DELETE FROM events; DELETE FROM details; DELETE FROM snoozes; DELETE FROM read_state;
                 DELETE FROM issue_labels; DELETE FROM issue_assignees; DELETE FROM issues; DELETE FROM repos;
                 DELETE FROM meta WHERE key IN ('viewer', 'last_discovery', 'last_sweep', 'rate_limit');",
            )?;
            Ok(())
        })
    }

    pub fn saved_views(&self) -> Result<Vec<SavedView>> {
        self.with(|conn| {
            let mut stmt = conn
                .prepare("SELECT id, name, query, icon, position FROM saved_views ORDER BY position, id")?;
            let rows = stmt.query_map([], |row| {
                Ok(SavedView {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    query: row.get(2)?,
                    icon: row.get(3)?,
                    position: row.get(4)?,
                })
            })?;
            Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
        })
    }

    pub fn save_view(&self, id: Option<i64>, name: &str, query: &str, icon: &str) -> Result<SavedView> {
        self.with(|conn| {
            let id = match id {
                Some(id) => {
                    conn.execute(
                        "UPDATE saved_views SET name = ?2, query = ?3, icon = ?4 WHERE id = ?1",
                        params![id, name, query, icon],
                    )?;
                    id
                }
                None => {
                    conn.execute(
                        "INSERT INTO saved_views (name, query, icon, position) VALUES (?1, ?2, ?3, (SELECT COALESCE(MAX(position), 0) + 1 FROM saved_views))",
                        params![name, query, icon],
                    )?;
                    conn.last_insert_rowid()
                }
            };
            Ok(conn.query_row(
                "SELECT id, name, query, icon, position FROM saved_views WHERE id = ?1",
                params![id],
                |row| {
                    Ok(SavedView {
                        id: row.get(0)?,
                        name: row.get(1)?,
                        query: row.get(2)?,
                        icon: row.get(3)?,
                        position: row.get(4)?,
                    })
                },
            )?)
        })
    }

    pub fn delete_view(&self, id: i64) -> Result<()> {
        self.with(|conn| {
            conn.execute("DELETE FROM saved_views WHERE id = ?1", params![id])?;
            Ok(())
        })
    }
}
