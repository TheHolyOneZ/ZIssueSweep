#![allow(clippy::too_many_arguments)]

mod api;
pub mod auth;
mod client;
pub mod docs;
mod error;
pub mod types;

pub use api::*;
pub use client::*;
pub use error::*;

#[cfg(test)]
mod tests;
