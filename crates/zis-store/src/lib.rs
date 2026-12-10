mod accounts;
mod activity;
mod apply;
mod db;
mod detail;
mod features;
mod filter;
mod items;
mod outbox;
mod overview;
mod plan;
mod reporter;
mod repos;
pub mod settings;
mod triage;
mod util;

pub use accounts::*;
pub use apply::*;
pub use db::*;
pub use detail::*;
pub use features::*;
pub use filter::*;
pub use items::*;
pub use outbox::*;
pub use plan::*;

pub use reporter::*;
pub use repos::*;
pub use triage::*;
pub use util::*;

pub mod involves {
    pub const AUTHOR: i64 = 1;
    pub const ASSIGNED: i64 = 2;
    pub const MENTIONED: i64 = 4;
    pub const TEAM_MENTIONED: i64 = 8;
    pub const REVIEW_REQUESTED: i64 = 16;
    pub const TEAM_REVIEW_REQUESTED: i64 = 32;
    pub const COMMENTED: i64 = 64;
    pub const REVIEWED: i64 = 128;
    pub const PARTICIPATING: i64 = 256;
    pub const FOLLOWING: i64 = 512;
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests;
