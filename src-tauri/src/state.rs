use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, RwLock};

use serde::Serialize;
use tokio::sync::Notify;
use zis_core::models::{RateLimit, SweepReport};
use zis_core::{Engine, Error, GitHub, Result, Store};

use crate::auth::{Storage, TokenVault};

pub struct AppState {
    pub store: Arc<Store>,
    pub vault: TokenVault,
    engine: RwLock<Option<Arc<Engine>>>,
    storage: Mutex<Option<Storage>>,
    pub sweeping: AtomicBool,
    pub reschedule: Notify,
    pub kick: Notify,
    pub sweep_done: Notify,
    pub next_sweep_at: Mutex<Option<String>>,
    pub last_report: Mutex<Option<SweepReport>>,
    pub last_error: Mutex<Option<String>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SweepStatus {
    pub running: bool,
    pub next_at: Option<String>,
    pub last: Option<SweepReport>,
    pub last_error: Option<String>,
    pub rate_limit: Option<RateLimit>,
}

impl AppState {
    pub fn new(store: Arc<Store>, vault: TokenVault) -> Self {
        let last_report =
            store.meta_get("last_sweep").ok().flatten().and_then(|raw| serde_json::from_str(&raw).ok());
        let state = Self {
            store,
            vault,
            engine: RwLock::new(None),
            storage: Mutex::new(None),
            sweeping: AtomicBool::new(false),
            reschedule: Notify::new(),
            kick: Notify::new(),
            sweep_done: Notify::new(),
            next_sweep_at: Mutex::new(None),
            last_report: Mutex::new(last_report),
            last_error: Mutex::new(None),
        };
        if let Some((token, storage)) = state.vault.load() {
            let _ = state.install_token(&token, storage);
        }
        state
    }

    pub fn install_token(&self, token: &str, storage: Storage) -> Result<Arc<Engine>> {
        let engine = Arc::new(Engine::new(GitHub::new(token)?, self.store.clone()));
        *self.engine.write().unwrap_or_else(|e| e.into_inner()) = Some(engine.clone());
        *self.storage.lock().unwrap_or_else(|e| e.into_inner()) = Some(storage);
        Ok(engine)
    }

    pub fn clear_engine(&self) {
        *self.engine.write().unwrap_or_else(|e| e.into_inner()) = None;
        *self.storage.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }

    pub fn engine(&self) -> Result<Arc<Engine>> {
        self.engine.read().unwrap_or_else(|e| e.into_inner()).clone().ok_or(Error::NoToken)
    }

    pub fn has_engine(&self) -> bool {
        self.engine.read().unwrap_or_else(|e| e.into_inner()).is_some()
    }

    pub fn storage(&self) -> Option<Storage> {
        *self.storage.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn status(&self) -> SweepStatus {
        SweepStatus {
            running: self.sweeping.load(Ordering::SeqCst),
            next_at: self.next_sweep_at.lock().unwrap_or_else(|e| e.into_inner()).clone(),
            last: self.last_report.lock().unwrap_or_else(|e| e.into_inner()).clone(),
            last_error: self.last_error.lock().unwrap_or_else(|e| e.into_inner()).clone(),
            rate_limit: self.store.rate_limit().ok().flatten(),
        }
    }
}
