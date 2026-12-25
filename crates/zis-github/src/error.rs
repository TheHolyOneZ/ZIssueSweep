use zis_model::{ApiError, ErrorKind};

#[derive(Debug, Clone, serde::Deserialize)]
pub struct GqlError {
    #[serde(default)]
    pub message: String,
    #[serde(default, rename = "type")]
    pub kind: Option<String>,
    #[serde(default)]
    pub path: Vec<serde_json::Value>,
}

impl GqlError {
    pub fn path_head(&self) -> Option<&str> {
        self.path.first().and_then(|v| v.as_str())
    }

    pub fn is_not_found(&self) -> bool {
        self.kind.as_deref() == Some("NOT_FOUND")
    }

    pub fn is_forbidden(&self) -> bool {
        matches!(self.kind.as_deref(), Some("FORBIDDEN"))
    }

    pub fn is_saml(&self) -> bool {
        self.message.contains("SAML") || self.message.contains("SSO")
    }
}

#[derive(Debug, Clone, thiserror::Error)]
pub enum GhError {
    #[error("GitHub rejected the token. Sign in again to keep sweeping.")]
    Unauthorized,
    #[error("{message}")]
    Forbidden { message: String, sso_url: Option<String> },
    #[error("{0}")]
    NotFound(String),
    #[error("GitHub's rate limit is used up until {reset_at}")]
    RateLimited { reset_at: i64 },
    #[error("GitHub asked us to slow down")]
    Secondary { retry_after_ms: u64 },
    #[error("GitHub didn't answer in time")]
    Timeout { maybe_applied: bool },
    #[error("{0}")]
    Network(String),
    #[error("GitHub returned {0}: {1}")]
    Server(u16, String),
    #[error("{}", .0.first().map(|e| e.message.as_str()).unwrap_or("GraphQL error"))]
    GraphQl(Vec<GqlError>),
    #[error("Unexpected response from GitHub: {0}")]
    Decode(String),
    #[error("ZIssueSweep's own database had a problem, so this isn't your sign-in: {0}")]
    Local(String),
    #[error("{0}")]
    Validation(String),
    #[error("Stopped")]
    Cancelled,
    #[error("Waiting for rate limit budget until {until}")]
    Deferred { until: i64 },
}

impl GhError {
    pub fn is_auth(&self) -> bool {
        matches!(self, GhError::Unauthorized)
    }

    pub fn is_rate(&self) -> bool {
        matches!(self, GhError::RateLimited { .. } | GhError::Secondary { .. } | GhError::Deferred { .. })
    }

    pub fn retryable(&self) -> bool {
        matches!(
            self,
            GhError::Network(_)
                | GhError::Server(502..=504, _)
                | GhError::Secondary { .. }
                | GhError::RateLimited { .. }
        )
    }

    pub fn retry_at(&self) -> Option<i64> {
        match self {
            GhError::RateLimited { reset_at } => Some(*reset_at),
            GhError::Deferred { until } => Some(*until),
            GhError::Secondary { retry_after_ms } => Some(now_ms() + *retry_after_ms as i64),
            _ => None,
        }
    }
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

impl From<GhError> for ApiError {
    fn from(e: GhError) -> Self {
        let kind = match &e {
            GhError::Unauthorized => ErrorKind::Unauthorized,
            GhError::Forbidden { .. } => ErrorKind::Forbidden,
            GhError::NotFound(_) => ErrorKind::NotFound,
            GhError::RateLimited { .. } | GhError::Secondary { .. } | GhError::Deferred { .. } => {
                ErrorKind::RateLimited
            }
            GhError::Timeout { .. } | GhError::Network(_) | GhError::Server(..) => ErrorKind::Network,
            GhError::GraphQl(_) | GhError::Decode(_) => ErrorKind::Github,
            GhError::Local(_) => ErrorKind::Db,
            GhError::Validation(_) => ErrorKind::Validation,
            GhError::Cancelled => ErrorKind::Cancelled,
        };
        ApiError { kind, message: e.to_string(), retry_at: e.retry_at() }
    }
}

pub type GhResult<T> = Result<T, GhError>;
