use serde::{Deserialize, Serialize};

use crate::{AccountId, Millis, RepoId};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum Affiliation {
    Owner,
    Member,
    Collaborator,
    Contributor,
    Manual,
    Participant,
}

impl Affiliation {
    pub fn as_str(self) -> &'static str {
        match self {
            Affiliation::Owner => "owner",
            Affiliation::Member => "member",
            Affiliation::Collaborator => "collaborator",
            Affiliation::Contributor => "contributor",
            Affiliation::Manual => "manual",
            Affiliation::Participant => "participant",
        }
    }

    pub fn parse(s: &str) -> Self {
        match s {
            "owner" => Affiliation::Owner,
            "member" => Affiliation::Member,
            "collaborator" => Affiliation::Collaborator,
            "contributor" => Affiliation::Contributor,
            "participant" => Affiliation::Participant,
            _ => Affiliation::Manual,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum Permission {
    Read,
    Triage,
    Write,
    Maintain,
    Admin,
}

impl Permission {
    pub fn as_str(self) -> &'static str {
        match self {
            Permission::Read => "read",
            Permission::Triage => "triage",
            Permission::Write => "write",
            Permission::Maintain => "maintain",
            Permission::Admin => "admin",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        Some(match s.to_ascii_lowercase().as_str() {
            "read" => Permission::Read,
            "triage" => Permission::Triage,
            "write" => Permission::Write,
            "maintain" => Permission::Maintain,
            "admin" => Permission::Admin,
            _ => return None,
        })
    }

    pub fn can_triage(self) -> bool {
        self >= Permission::Triage
    }

    pub fn can_write(self) -> bool {
        self >= Permission::Write
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum SyncScope {
    #[default]
    Auto,
    All,
    Mine,
}

impl SyncScope {
    pub fn as_db(self) -> Option<&'static str> {
        match self {
            SyncScope::Auto => None,
            SyncScope::All => Some("all"),
            SyncScope::Mine => Some("mine"),
        }
    }

    pub fn from_db(s: Option<&str>) -> Self {
        match s {
            Some("all") => SyncScope::All,
            Some("mine") => SyncScope::Mine,
            _ => SyncScope::Auto,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum HistoryState {
    Off,
    Pending,
    Done,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RepoAccess {
    pub account_id: AccountId,
    pub affiliation: Affiliation,
    pub permission: Option<Permission>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Repo {
    pub id: RepoId,
    pub host: String,
    pub owner: String,
    pub name: String,
    pub full_name: String,
    pub description: Option<String>,
    pub url: String,
    pub is_private: bool,
    pub is_archived: bool,
    pub is_fork: bool,
    pub has_issues: bool,
    pub pushed_at: Option<Millis>,
    pub access: Vec<RepoAccess>,
    pub affiliation: Affiliation,
    pub permission: Option<Permission>,
    pub pinned: bool,
    pub muted: bool,
    pub excluded: bool,
    pub manual: bool,
    pub present: bool,
    pub hue: Option<i32>,
    pub scope: SyncScope,
    pub only_mine: bool,
    pub open_issues: i64,
    pub open_prs: i64,
    pub closed: i64,
    pub unread: i64,
    pub active_at: Option<Millis>,
    pub last_synced_at: Option<Millis>,
    pub history: HistoryState,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RepoPatch {
    pub pinned: Option<bool>,
    pub muted: Option<bool>,
    pub excluded: Option<bool>,
    pub hue: Option<i32>,
    pub scope: Option<SyncScope>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Label {
    pub name: String,
    pub color: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct LabelInput {
    pub name: String,
    pub color: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum MilestoneState {
    Open,
    Closed,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Milestone {
    pub id: String,
    pub number: i64,
    pub title: String,
    pub state: MilestoneState,
    pub due_on: Option<Millis>,
    pub description: Option<String>,
    pub open_count: i64,
    pub closed_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct MilestoneInput {
    pub title: String,
    pub due_on: Option<Millis>,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct UserRef {
    pub login: String,
    pub name: Option<String>,
    pub avatar_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct IssueTypeRef {
    pub id: String,
    pub name: String,
    pub color: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RepoHit {
    pub host: String,
    pub full_name: String,
    pub description: Option<String>,
    pub stars: i64,
    pub is_private: bool,
    pub is_archived: bool,
    pub has_issues: bool,
    pub permission: Option<Permission>,
    pub repo_id: Option<RepoId>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum FormFieldKind {
    Markdown,
    Input,
    Textarea,
    Dropdown,
    Checkboxes,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FormOption {
    pub label: String,
    pub required: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FormField {
    pub kind: FormFieldKind,
    pub id: String,
    pub label: String,
    pub description: Option<String>,
    pub placeholder: Option<String>,
    pub value: Option<String>,
    pub render: Option<String>,
    pub required: bool,
    pub multiple: bool,
    pub default_index: Option<i64>,
    pub options: Vec<FormOption>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct IssueTemplate {
    pub file: String,
    pub name: String,
    pub about: Option<String>,
    pub title: Option<String>,
    pub labels: Vec<String>,
    pub body: Option<String>,
    pub fields: Vec<FormField>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ContactLink {
    pub name: String,
    pub url: String,
    pub about: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct IssueTemplates {
    pub templates: Vec<IssueTemplate>,
    pub blank_allowed: bool,
    pub contact_links: Vec<ContactLink>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SimilarIssue {
    pub number: i64,
    pub title: String,
    pub url: String,
    pub state: crate::ItemState,
    pub state_reason: Option<crate::StateReason>,
    pub comment_count: i64,
    pub updated_at: Millis,
    pub item_id: Option<crate::ItemId>,
}
