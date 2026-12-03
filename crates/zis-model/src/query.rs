use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum Lens {
    Inbox,
    Review,
    Assigned,
    Mentioned,
    NeedsReply,
    Created,
    Stale,
    Snoozed,
    Today,
    Open,
    Closed,
    All,
}

impl Lens {
    pub const ALL: [Lens; 12] = [
        Lens::Inbox,
        Lens::Review,
        Lens::Assigned,
        Lens::Mentioned,
        Lens::NeedsReply,
        Lens::Created,
        Lens::Stale,
        Lens::Snoozed,
        Lens::Today,
        Lens::Open,
        Lens::Closed,
        Lens::All,
    ];

    pub fn default_state(self) -> StateFilter {
        match self {
            Lens::Inbox | Lens::Snoozed | Lens::All => StateFilter::All,
            Lens::Closed => StateFilter::Closed,
            _ => StateFilter::Open,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum Scope {
    Issues,
    Pulls,
    All,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum StateFilter {
    Open,
    Closed,
    All,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct QueryCtx {
    pub scope: Scope,
    pub lens: Lens,
    pub q: String,
}

impl QueryCtx {
    pub fn new(scope: Scope, lens: Lens, q: impl Into<String>) -> Self {
        Self { scope, lens, q: q.into() }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct LensCount {
    pub lens: Lens,
    pub count: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct StateCounts {
    pub open: i64,
    pub closed: i64,
    pub all: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ChipSpec {
    pub key: String,
    pub q: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ChipCount {
    pub key: String,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ScopeCounts {
    pub issues: i64,
    pub pulls: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Counts {
    pub total: i64,
    pub lenses: Vec<LensCount>,
    pub states: StateCounts,
    pub chips: Vec<ChipCount>,
    pub unread: ScopeCounts,
    pub session: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Facet {
    pub value: String,
    pub color: Option<String>,
    pub count: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Facets {
    pub labels: Vec<Facet>,
    pub authors: Vec<Facet>,
    pub assignees: Vec<Facet>,
    pub owners: Vec<Facet>,
    pub repos: Vec<Facet>,
    pub milestones: Vec<Facet>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum TokenKind {
    Qualifier,
    Text,
    Number,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct QueryToken {
    pub kind: TokenKind,
    pub negated: bool,
    pub key: Option<String>,
    pub value: String,
    pub start: i32,
    pub end: i32,
    pub valid: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct QueryCheck {
    pub tokens: Vec<QueryToken>,
    pub errors: Vec<String>,
}
