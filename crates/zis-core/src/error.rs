use serde::{Serialize, Serializer};

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("network error: {0}")]
    Http(#[from] reqwest::Error),
    #[error("GitHub rejected the token. Check that it is valid and has the repo scope.")]
    Unauthorized,
    #[error("GitHub rate limit reached, resets at {reset_at}")]
    RateLimited { reset_at: String },
    #[error("GitHub returned {status}: {message}")]
    Status { status: u16, message: String },
    #[error("GitHub GraphQL error: {}", .0.join("; "))]
    GraphQl(Vec<String>),
    #[error("database error: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("invalid data: {0}")]
    Json(#[from] serde_json::Error),
    #[error("not found: {0}")]
    NotFound(String),
    #[error("no GitHub token configured")]
    NoToken,
    #[error("{0}")]
    Other(String),
}

impl Error {
    pub fn kind(&self) -> &'static str {
        match self {
            Self::Http(_) => "network",
            Self::Unauthorized => "unauthorized",
            Self::RateLimited { .. } => "rateLimited",
            Self::Status { .. } => "status",
            Self::GraphQl(_) => "graphql",
            Self::Db(_) => "db",
            Self::Json(_) => "json",
            Self::NotFound(_) => "notFound",
            Self::NoToken => "noToken",
            Self::Other(_) => "other",
        }
    }
}

impl Serialize for Error {
    fn serialize<S: Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let mut state = serializer.serialize_struct("Error", 2)?;
        state.serialize_field("kind", self.kind())?;
        state.serialize_field("message", &self.to_string())?;
        state.end()
    }
}

pub type Result<T> = std::result::Result<T, Error>;
