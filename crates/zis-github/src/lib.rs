#![allow(clippy::too_many_arguments)]

mod api;
pub mod auth;
mod client;
pub mod docs;
mod error;
mod reporter;
mod templates;
pub mod types;

pub use api::*;
pub use client::*;
pub use error::*;
pub use reporter::*;
pub use templates::parse as parse_templates;

#[cfg(test)]
mod tests;
