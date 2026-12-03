use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum ErrorKind {
    Network,
    Unauthorized,
    Forbidden,
    RateLimited,
    NotFound,
    Validation,
    Conflict,
    Github,
    Db,
    Cancelled,
    NoAccount,
    Unsupported,
    Other,
}

#[derive(Debug, Clone, thiserror::Error, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
#[error("{message}")]
pub struct ApiError {
    pub kind: ErrorKind,
    pub message: String,
    pub retry_at: Option<i64>,
}

impl ApiError {
    pub fn new(kind: ErrorKind, message: impl Into<String>) -> Self {
        Self { kind, message: message.into(), retry_at: None }
    }

    pub fn validation(message: impl Into<String>) -> Self {
        Self::new(ErrorKind::Validation, message)
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self::new(ErrorKind::NotFound, message)
    }

    pub fn other(message: impl Into<String>) -> Self {
        Self::new(ErrorKind::Other, message)
    }

    pub fn db(message: impl Into<String>) -> Self {
        Self::new(ErrorKind::Db, message)
    }

    pub fn is_auth(&self) -> bool {
        matches!(self.kind, ErrorKind::Unauthorized)
    }

    pub fn is_retryable(&self) -> bool {
        matches!(self.kind, ErrorKind::Network | ErrorKind::RateLimited)
    }
}

pub type ApiResult<T> = Result<T, ApiError>;
