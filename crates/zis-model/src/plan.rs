use serde::{Deserialize, Serialize};

use crate::{ItemId, ItemSummary, Millis, RepoId, Scope};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PlanInfo {
    pub day: Option<String>,
    pub hide: bool,
    pub rank: Option<f64>,
    pub remind_at: Option<Millis>,
    pub has_note: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PlanEntry {
    pub item_id: ItemId,
    pub day: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum GroupBy {
    Repo,
    Owner,
    Milestone,
    Assignee,
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum GroupRule {
    MostOpen,
    FewestOpen,
    OldestIssue,
    RecentActivity,
    PinnedFirst,
    MostPlanned,
    Name,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum ItemRule {
    Manual,
    Planned,
    Priority,
    Oldest,
    Newest,
    MostReactions,
    MostComments,
    RecentActivity,
    LeastActivity,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum Who {
    Anyone,
    Me,
    Unassigned,
    MeOrUnassigned,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Recipe {
    pub id: i64,
    pub name: String,
    pub group: GroupBy,
    pub group_order: Vec<GroupRule>,
    pub item_order: Vec<ItemRule>,
    pub scope: Scope,
    pub who: Who,
    pub q: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct QueueGroup {
    pub key: String,
    pub title: String,
    pub repo_id: Option<RepoId>,
    pub hue: Option<i32>,
    pub count: i64,
    pub oldest_at: Option<Millis>,
    pub planned: i64,
    pub items: Vec<ItemSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Queue {
    pub groups: Vec<QueueGroup>,
    pub total: i64,
}
