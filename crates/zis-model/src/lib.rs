mod account;
mod error;
mod features;
mod item;
mod plan;
mod query;
pub mod remote;
mod repo;
mod settings;
mod sync;

pub use account::*;
pub use error::*;
pub use features::*;
pub use item::*;
pub use plan::*;
pub use query::*;
pub use repo::*;
pub use settings::*;
pub use sync::*;

pub type ItemId = i64;
pub type RepoId = i64;
pub type AccountId = i64;
pub type Millis = i64;

pub const GITHUB_HOST: &str = "github.com";

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Actor {
    pub login: String,
    pub avatar_url: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum Platform {
    Linux,
    Windows,
    Macos,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub platform: Platform,
    pub data_dir: String,
    pub gh_available: bool,
    pub wayland: bool,
}

#[derive(Debug, Clone, Default, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CacheStats {
    pub db_bytes: i64,
    pub repos: i64,
    pub items: i64,
    pub comments: i64,
    pub pending_ops: i64,
}
