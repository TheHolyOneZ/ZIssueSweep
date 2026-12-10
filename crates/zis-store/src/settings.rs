use rusqlite::{Connection, OptionalExtension, params};
use zis_model::{ChangeReason, Settings};

use crate::{Domain, Store, StoreResult};

pub fn load(conn: &Connection) -> StoreResult<Settings> {
    let raw: Option<String> =
        conn.query_row("SELECT value FROM settings WHERE key='settings'", [], |r| r.get(0)).optional()?;
    Ok(match raw {
        Some(json) => serde_json::from_str(&json).unwrap_or_default(),
        None => Settings::default(),
    })
}

pub fn kv_get(conn: &Connection, key: &str) -> StoreResult<Option<String>> {
    Ok(conn.query_row("SELECT value FROM kv WHERE key=?1", [key], |r| r.get(0)).optional()?)
}

pub fn kv_set(conn: &Connection, key: &str, value: &str) -> StoreResult<()> {
    conn.execute(
        "INSERT INTO kv(key, value) VALUES(?1, ?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        params![key, value],
    )?;
    Ok(())
}

impl Store {
    pub async fn get_settings(&self) -> StoreResult<Settings> {
        self.read(load).await
    }

    pub async fn save_settings(&self, settings: Settings) -> StoreResult<Settings> {
        let json = serde_json::to_string(&settings)?;
        let saved = settings.clone();
        let outside = settings.outside_only_mine;
        self.write(ChangeReason::Local, move |ctx| {
            ctx.tx.execute(
                "INSERT INTO settings(key, value) VALUES('settings', ?1)
                 ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                [json],
            )?;
            crate::refresh_scopes(ctx, outside)?;
            ctx.dirty(Domain::Settings);
            Ok(())
        })
        .await?;
        self.set_settings_cache(saved.clone());
        Ok(saved)
    }

    pub async fn kv(&self, key: &'static str) -> StoreResult<Option<String>> {
        self.read(move |c| kv_get(c, key)).await
    }

    pub async fn set_kv(&self, key: &'static str, value: String) -> StoreResult<()> {
        self.raw_write(move |c| kv_set(c, key, &value)).await
    }
}
