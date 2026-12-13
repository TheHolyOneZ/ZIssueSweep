#![allow(clippy::too_many_arguments)]

mod api;
mod assets;
pub mod auth;
mod client;
pub mod docs;
mod error;
mod reporter;
mod templates;
pub mod types;

pub use api::*;
pub use assets::{MAX_ASSET_BYTES, asset_type};
pub use client::*;
pub use error::*;
pub use reporter::*;
pub use templates::parse as parse_templates;

#[cfg(test)]
mod tests;
