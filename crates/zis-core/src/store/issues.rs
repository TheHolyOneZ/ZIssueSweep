use rusqlite::types::Value;
use rusqlite::{OptionalExtension, Row, Transaction, params, params_from_iter};

use super::repos::UNREAD_SQL;
use super::{Store, iso_days_ago, now_iso};
use crate::error::{Error, Result};
use crate::github::types::GqlIssue;
use crate::models::{
    ActivityEntry, Actor, DayCount, Facet, Facets, IssueDetail, IssueFilter, IssuePage, IssueRef,
    IssueSummary, Label, Lens, LensCount, Overview, RangeField, RangeOp, RepoStat, SortKey, SweepEvent,
    SweepEventKind, UnreadKind,
};

#[derive(Debug, Clone, PartialEq)]
pub struct IssueRecord {
    pub id: String,
    pub repo_id: String,
    pub number: i64,
    pub title: String,
    pub state: String,
    pub state_reason: Option<String>,
    pub url: String,
    pub author: Option<Actor>,
    pub created_at: String,
    pub updated_at: String,
    pub closed_at: Option<String>,
    pub body_text: String,
    pub locked: bool,
    pub milestone: Option<String>,
    pub comment_count: i64,
    pub reaction_count: i64,
    pub last_comment_author: Option<String>,
    pub last_comment_at: Option<String>,
    pub last_comment_text: String,
    pub labels: Vec<Label>,
    pub assignees: Vec<Actor>,
}

impl IssueRecord {
    pub fn from_gql(issue: GqlIssue, repo_id: &str) -> Self {
        let comment_count = issue.comments.total_count.unwrap_or(0);
        let last = issue.comments.nodes.iter().flatten().last().cloned();
        Self {
            id: issue.id,
            repo_id: issue.repository.map(|r| r.id).unwrap_or_else(|| repo_id.to_string()),
            number: issue.number,
            title: issue.title,
            state: issue.state,
            state_reason: issue.state_reason,
            url: issue.url,
            author: issue.author.map(Into::into),
            created_at: issue.created_at,
            updated_at: issue.updated_at,
            closed_at: issue.closed_at,
            body_text: truncate(&issue.body_text, 6000),
            locked: issue.locked,
            milestone: issue.milestone.map(|m| m.title),
            comment_count,
            reaction_count: issue.reactions.map(|r| r.total_count).unwrap_or(0),
            last_comment_author: last.as_ref().and_then(|c| c.author.as_ref().map(|a| a.login.clone())),
            last_comment_at: last.as_ref().map(|c| c.created_at.clone()),
            last_comment_text: last.map(|c| truncate(&c.body_text, 2000)).unwrap_or_default(),
            labels: issue.labels.map(|c| c.items()).unwrap_or_default().into_iter().map(Into::into).collect(),
            assignees: issue.assignees.items().into_iter().map(Into::into).collect(),
        }
    }

    pub fn last_actor(&self) -> Option<&str> {
        if self.comment_count > 0 {
            self.last_comment_author.as_deref()
        } else {
            self.author.as_ref().map(|a| a.login.as_str())
        }
    }
}

fn truncate(text: &str, max: usize) -> String {
    if text.len() <= max {
        return text.to_string();
    }
    let mut end = max;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    text[..end].to_string()
}

#[derive(Debug, Clone)]
pub struct ApplyContext<'a> {
    pub viewer: &'a str,
    pub import: bool,
    pub quiet: bool,
    pub import_cutoff: &'a str,
    pub now: &'a str,
}

struct Existing {
    state: String,
    comment_count: i64,
}

fn mentions(text: &str, viewer: &str) -> bool {
    if viewer.is_empty() {
        return false;
    }
    let needle = format!("@{}", viewer.to_lowercase());
    let haystack = text.to_lowercase();
    haystack.match_indices(&needle).any(|(idx, _)| {
        let after = haystack[idx + needle.len()..].chars().next();
        !matches!(after, Some(c) if c.is_alphanumeric() || c == '-' || c == '_')
    })
}

pub(crate) fn upsert_issue(tx: &Transaction<'_>, rec: &IssueRecord, now: &str) -> Result<()> {
    tx.execute(
        "INSERT INTO issues (id, repo_id, number, title, state, state_reason, url, author_login, author_avatar, created_at, updated_at, closed_at, body_text, locked, milestone, comment_count, reaction_count, last_comment_author, last_comment_at, last_comment_text, labels_json, assignees_json, first_seen_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23)
         ON CONFLICT(id) DO UPDATE SET
           repo_id = excluded.repo_id, number = excluded.number, title = excluded.title, state = excluded.state,
           state_reason = excluded.state_reason, url = excluded.url, author_login = excluded.author_login,
           author_avatar = excluded.author_avatar, created_at = excluded.created_at, updated_at = excluded.updated_at,
           closed_at = excluded.closed_at, body_text = excluded.body_text, locked = excluded.locked,
           milestone = excluded.milestone, comment_count = excluded.comment_count, reaction_count = excluded.reaction_count,
           last_comment_author = excluded.last_comment_author, last_comment_at = excluded.last_comment_at,
           last_comment_text = excluded.last_comment_text, labels_json = excluded.labels_json,
           assignees_json = excluded.assignees_json",
        params![
            rec.id,
            rec.repo_id,
            rec.number,
            rec.title,
            rec.state,
            rec.state_reason,
            rec.url,
            rec.author.as_ref().map(|a| a.login.clone()),
            rec.author.as_ref().map(|a| a.avatar_url.clone()),
            rec.created_at,
            rec.updated_at,
            rec.closed_at,
            rec.body_text,
            rec.locked,
            rec.milestone,
            rec.comment_count,
            rec.reaction_count,
            rec.last_comment_author,
            rec.last_comment_at,
            rec.last_comment_text,
            serde_json::to_string(&rec.labels)?,
            serde_json::to_string(&rec.assignees)?,
            now,
        ],
    )?;
    tx.execute("DELETE FROM issue_labels WHERE issue_id = ?1", params![rec.id])?;
    for label in &rec.labels {
        tx.execute(
            "INSERT OR IGNORE INTO issue_labels (issue_id, name, color) VALUES (?1, ?2, ?3)",
            params![rec.id, label.name, label.color],
        )?;
    }
    tx.execute("DELETE FROM issue_assignees WHERE issue_id = ?1", params![rec.id])?;
    for assignee in &rec.assignees {
        tx.execute(
            "INSERT OR IGNORE INTO issue_assignees (issue_id, login) VALUES (?1, ?2)",
            params![rec.id, assignee.login],
        )?;
    }
    Ok(())
}

fn mark_seen_tx(tx: &Transaction<'_>, id: &str, now: &str) -> Result<()> {
    tx.execute(
        "INSERT INTO read_state (issue_id, seen_updated_at, seen_comment_count, seen_at)
         SELECT id, updated_at, comment_count, ?2 FROM issues WHERE id = ?1
         ON CONFLICT(issue_id) DO UPDATE SET seen_updated_at = excluded.seen_updated_at,
           seen_comment_count = excluded.seen_comment_count, seen_at = excluded.seen_at",
        params![id, now],
    )?;
    Ok(())
}

pub(crate) fn apply_issue(
    tx: &Transaction<'_>,
    rec: &IssueRecord,
    repo_full_name: &str,
    ctx: &ApplyContext<'_>,
) -> Result<Vec<SweepEvent>> {
    let existing = tx
        .query_row("SELECT state, comment_count FROM issues WHERE id = ?1", params![rec.id], |row| {
            Ok(Existing { state: row.get(0)?, comment_count: row.get(1)? })
        })
        .optional()?;
    upsert_issue(tx, rec, ctx.now)?;
    if mentions(&rec.body_text, ctx.viewer) || mentions(&rec.last_comment_text, ctx.viewer) {
        tx.execute("UPDATE issues SET mentioned = 1 WHERE id = ?1", params![rec.id])?;
    }
    if ctx.quiet {
        if existing.is_none() {
            mark_seen_tx(tx, &rec.id, ctx.now)?;
        }
        return Ok(Vec::new());
    }

    let viewer_last = rec.last_actor().is_some_and(|a| a.eq_ignore_ascii_case(ctx.viewer));
    let event = |kind: SweepEventKind, actor: Option<String>, at: String, text: &str| SweepEvent {
        kind,
        issue_id: rec.id.clone(),
        repo_full_name: repo_full_name.to_string(),
        number: rec.number,
        title: rec.title.clone(),
        actor,
        at,
        mentions_viewer: mentions(text, ctx.viewer),
    };
    let mut events = Vec::new();

    match existing {
        None => {
            let quiet_import = ctx.import && rec.updated_at.as_str() < ctx.import_cutoff;
            if viewer_last || quiet_import {
                mark_seen_tx(tx, &rec.id, ctx.now)?;
            } else if !ctx.import && rec.state == "OPEN" {
                events.push(event(
                    SweepEventKind::NewIssue,
                    rec.author.as_ref().map(|a| a.login.clone()),
                    rec.created_at.clone(),
                    &rec.body_text,
                ));
            }
        }
        Some(old) => {
            if rec.comment_count > old.comment_count && !viewer_last {
                events.push(event(
                    SweepEventKind::NewComment,
                    rec.last_comment_author.clone(),
                    rec.last_comment_at.clone().unwrap_or_else(|| rec.updated_at.clone()),
                    &rec.last_comment_text,
                ));
            }
            if old.state != rec.state {
                let kind =
                    if rec.state == "CLOSED" { SweepEventKind::Closed } else { SweepEventKind::Reopened };
                events.push(event(
                    kind,
                    None,
                    rec.closed_at.clone().unwrap_or_else(|| rec.updated_at.clone()),
                    "",
                ));
            }
            if viewer_last {
                mark_seen_tx(tx, &rec.id, ctx.now)?;
            }
        }
    }
    Ok(events)
}

const SUMMARY_COLUMNS: &str = "i.id, i.repo_id, r.full_name, r.owner, r.name, i.number, i.title, i.state, i.state_reason, i.url,
  i.author_login, i.author_avatar, i.created_at, i.updated_at, i.closed_at, i.labels_json, i.assignees_json, i.milestone,
  i.comment_count, i.reaction_count, i.last_comment_author, i.last_comment_at, substr(i.body_text, 1, 280), i.locked,
  rs.issue_id IS NOT NULL, rs.seen_updated_at, rs.seen_comment_count, sn.until";

const SUMMARY_FROM: &str = "FROM issues i
  JOIN repos r ON r.id = i.repo_id
  LEFT JOIN read_state rs ON rs.issue_id = i.id
  LEFT JOIN snoozes sn ON sn.issue_id = i.id AND sn.until > ?";

fn summary_from_row(row: &Row<'_>, viewer: &str) -> rusqlite::Result<IssueSummary> {
    let author_login: Option<String> = row.get(10)?;
    let author_avatar: Option<String> = row.get(11)?;
    let labels_json: String = row.get(15)?;
    let assignees_json: String = row.get(16)?;
    let comment_count: i64 = row.get(18)?;
    let last_comment_author: Option<String> = row.get(20)?;
    let state: String = row.get(7)?;
    let seen: bool = row.get(24)?;
    let seen_updated_at: Option<String> = row.get(25)?;
    let seen_comment_count: Option<i64> = row.get(26)?;
    let updated_at: String = row.get(13)?;
    let unread = if !seen {
        UnreadKind::New
    } else if comment_count > seen_comment_count.unwrap_or(0) {
        UnreadKind::Comments
    } else if seen_updated_at.as_deref().is_some_and(|s| updated_at.as_str() > s) {
        UnreadKind::Updated
    } else {
        UnreadKind::None
    };
    let last_actor = if comment_count > 0 { last_comment_author.clone() } else { author_login.clone() };
    let needs_reply = state == "OPEN"
        && !author_login.as_deref().unwrap_or("").eq_ignore_ascii_case(viewer)
        && !last_actor.as_deref().unwrap_or("").eq_ignore_ascii_case(viewer);
    Ok(IssueSummary {
        id: row.get(0)?,
        repo_id: row.get(1)?,
        repo_full_name: row.get(2)?,
        repo_owner: row.get(3)?,
        repo_name: row.get(4)?,
        number: row.get(5)?,
        title: row.get(6)?,
        state,
        state_reason: row.get(8)?,
        url: row.get(9)?,
        author: author_login.map(|login| Actor { login, avatar_url: author_avatar.unwrap_or_default() }),
        created_at: row.get(12)?,
        updated_at,
        closed_at: row.get(14)?,
        labels: serde_json::from_str(&labels_json).unwrap_or_default(),
        assignees: serde_json::from_str(&assignees_json).unwrap_or_default(),
        milestone: row.get(17)?,
        comment_count,
        reaction_count: row.get(19)?,
        last_comment_author,
        last_comment_at: row.get(21)?,
        snippet: row.get::<_, String>(22)?.split_whitespace().collect::<Vec<_>>().join(" "),
        locked: row.get(23)?,
        unread,
        new_comments: if seen { (comment_count - seen_comment_count.unwrap_or(0)).max(0) } else { 0 },
        snoozed_until: row.get(27)?,
        needs_reply,
    })
}

#[derive(Default)]
struct Where {
    clauses: Vec<String>,
    params: Vec<Value>,
}

impl Where {
    fn add(&mut self, clause: impl Into<String>, params: impl IntoIterator<Item = Value>) {
        self.clauses.push(clause.into());
        self.params.extend(params);
    }

    fn sql(&self) -> String {
        if self.clauses.is_empty() { String::new() } else { format!("WHERE {}", self.clauses.join(" AND ")) }
    }
}

fn text(v: &str) -> Value {
    Value::Text(v.to_string())
}

fn placeholders(n: usize) -> String {
    vec!["?"; n].join(", ")
}

fn lower_list(values: &[String], viewer: &str) -> Vec<Value> {
    values
        .iter()
        .map(|v| {
            let v = v.trim().trim_start_matches('@');
            if v.eq_ignore_ascii_case("me") { viewer.to_lowercase() } else { v.to_lowercase() }
        })
        .map(Value::Text)
        .collect()
}

fn reply_owed_sql(a: &str, b: &str) -> String {
    format!(
        "(lower(COALESCE(i.author_login, '')) != {a} AND lower(CASE WHEN i.comment_count > 0 THEN COALESCE(i.last_comment_author, '') ELSE COALESCE(i.author_login, '') END) != {b})"
    )
}

fn needs_reply_sql(a: &str, b: &str) -> String {
    format!("(i.state = 'OPEN' AND {})", reply_owed_sql(a, b))
}

pub fn effective_state(filter: &IssueFilter) -> &'static str {
    match filter.state.as_deref().map(str::to_lowercase).as_deref() {
        Some("open") => "open",
        Some("closed") => "closed",
        Some("all" | "any" | "open-closed") => "all",
        _ => filter.lens.default_state(),
    }
}

fn reason_value(reason: &str) -> Option<&'static str> {
    match reason.trim().to_lowercase().replace(['_', ' '], "-").as_str() {
        "completed" | "done" => Some("COMPLETED"),
        "not-planned" | "notplanned" | "wontfix" => Some("NOT_PLANNED"),
        "duplicate" | "dup" => Some("DUPLICATE"),
        "reopened" => Some("REOPENED"),
        _ => None,
    }
}

pub fn fts_query(input: &str) -> Option<String> {
    let tokens: Vec<String> = input
        .split(|c: char| !c.is_alphanumeric() && c != '_' && c != '-')
        .map(|t| t.trim_matches('-'))
        .filter(|t| !t.is_empty())
        .map(|t| format!("\"{}\"*", t.replace('"', "")))
        .collect();
    (!tokens.is_empty()).then(|| tokens.join(" "))
}

fn build_where(filter: &IssueFilter, viewer: &str, stale_days: u32) -> Where {
    let viewer_lc = viewer.to_lowercase();
    let mut w = Where::default();
    w.add("r.present = 1 AND r.excluded = 0", []);
    match filter.lens {
        Lens::Inbox => w.add(format!("{UNREAD_SQL} AND sn.issue_id IS NULL"), []),
        Lens::Assigned => w.add(
            "sn.issue_id IS NULL AND EXISTS (SELECT 1 FROM issue_assignees a WHERE a.issue_id = i.id AND lower(a.login) = ?)",
            [text(&viewer_lc)],
        ),
        Lens::Mentioned => {
            let needle = format!("@{viewer_lc}");
            w.add(
                "sn.issue_id IS NULL AND (i.mentioned = 1 OR instr(lower(i.body_text), ?) > 0 OR instr(lower(i.last_comment_text), ?) > 0)",
                [text(&needle), text(&needle)],
            )
        }
        Lens::NeedsReply => w.add(
            format!("{} AND sn.issue_id IS NULL", reply_owed_sql("?", "?")),
            [text(&viewer_lc), text(&viewer_lc)],
        ),
        Lens::Created => w.add("lower(COALESCE(i.author_login, '')) = ? AND sn.issue_id IS NULL", [text(&viewer_lc)]),
        Lens::Stale => w.add(
            "sn.issue_id IS NULL AND i.updated_at < ?",
            [text(&iso_days_ago(i64::from(stale_days.max(1))))],
        ),
        Lens::Snoozed => w.add("sn.issue_id IS NOT NULL", []),
        Lens::Open => w.add("sn.issue_id IS NULL", []),
        Lens::Closed | Lens::All => {}
    }
    match effective_state(filter) {
        "open" => w.add("i.state = 'OPEN'", []),
        "closed" => w.add("i.state = 'CLOSED'", []),
        _ => {}
    }
    if !filter.include_muted && filter.repos.is_empty() && filter.lens != Lens::All {
        w.add("r.muted = 0", []);
    }
    if !filter.repos.is_empty() {
        let list = lower_list(&filter.repos, viewer);
        let ph = placeholders(list.len());
        let mut params = list.clone();
        params.extend(list);
        w.add(format!("(lower(r.full_name) IN ({ph}) OR lower(r.name) IN ({ph}))"), params);
    }
    if !filter.exclude_repos.is_empty() {
        let list = lower_list(&filter.exclude_repos, viewer);
        let ph = placeholders(list.len());
        let mut params = list.clone();
        params.extend(list);
        w.add(format!("(lower(r.full_name) NOT IN ({ph}) AND lower(r.name) NOT IN ({ph}))"), params);
    }
    if !filter.owners.is_empty() {
        let list = lower_list(&filter.owners, viewer);
        w.add(format!("lower(r.owner) IN ({})", placeholders(list.len())), list);
    }
    if !filter.exclude_owners.is_empty() {
        let list = lower_list(&filter.exclude_owners, viewer);
        w.add(format!("lower(r.owner) NOT IN ({})", placeholders(list.len())), list);
    }
    let reasons: Vec<Value> =
        filter.reasons.iter().filter_map(|r| reason_value(r)).map(|r| Value::Text(r.to_string())).collect();
    if !reasons.is_empty() {
        w.add(format!("i.state_reason IN ({})", placeholders(reasons.len())), reasons);
    }
    if !filter.milestones.is_empty() {
        let list: Vec<Value> =
            filter.milestones.iter().map(|m| Value::Text(m.trim().to_lowercase())).collect();
        w.add(format!("lower(COALESCE(i.milestone, '')) IN ({})", placeholders(list.len())), list);
    }
    if filter.no_milestone {
        w.add("(i.milestone IS NULL OR i.milestone = '')", []);
    }
    for range in &filter.ranges {
        let column = match range.field {
            RangeField::Updated => "i.updated_at",
            RangeField::Created => "i.created_at",
            RangeField::Closed => "i.closed_at",
            RangeField::Comments => "i.comment_count",
            RangeField::Reactions => "i.reaction_count",
        };
        match (range.field, range.op) {
            (RangeField::Comments | RangeField::Reactions, RangeOp::Gt) => {
                w.add(format!("{column} > ?"), [Value::Integer(range.value)])
            }
            (RangeField::Comments | RangeField::Reactions, RangeOp::Lt) => {
                w.add(format!("{column} < ?"), [Value::Integer(range.value)])
            }
            (_, RangeOp::Lt) => w.add(format!("{column} >= ?"), [text(&iso_days_ago(range.value.max(0)))]),
            (_, RangeOp::Gt) => w.add(format!("{column} < ?"), [text(&iso_days_ago(range.value.max(0)))]),
        }
    }
    for label in &filter.labels {
        w.add(
            "EXISTS (SELECT 1 FROM issue_labels l WHERE l.issue_id = i.id AND lower(l.name) = ?)",
            [Value::Text(label.to_lowercase())],
        );
    }
    for label in &filter.exclude_labels {
        w.add(
            "NOT EXISTS (SELECT 1 FROM issue_labels l WHERE l.issue_id = i.id AND lower(l.name) = ?)",
            [Value::Text(label.to_lowercase())],
        );
    }
    if !filter.assignees.is_empty() {
        let list = lower_list(&filter.assignees, viewer);
        w.add(
            format!(
                "EXISTS (SELECT 1 FROM issue_assignees a WHERE a.issue_id = i.id AND lower(a.login) IN ({}))",
                placeholders(list.len())
            ),
            list,
        );
    }
    if !filter.exclude_assignees.is_empty() {
        let list = lower_list(&filter.exclude_assignees, viewer);
        w.add(
            format!(
                "NOT EXISTS (SELECT 1 FROM issue_assignees a WHERE a.issue_id = i.id AND lower(a.login) IN ({}))",
                placeholders(list.len())
            ),
            list,
        );
    }
    if !filter.authors.is_empty() {
        let list = lower_list(&filter.authors, viewer);
        w.add(format!("lower(COALESCE(i.author_login, '')) IN ({})", placeholders(list.len())), list);
    }
    if !filter.exclude_authors.is_empty() {
        let list = lower_list(&filter.exclude_authors, viewer);
        w.add(format!("lower(COALESCE(i.author_login, '')) NOT IN ({})", placeholders(list.len())), list);
    }
    if filter.needs_reply {
        w.add(reply_owed_sql("?", "?"), [text(&viewer_lc), text(&viewer_lc)]);
    }
    if filter.no_comments {
        w.add("i.comment_count = 0", []);
    }
    if filter.unread_only {
        w.add(UNREAD_SQL, []);
    }
    if filter.no_assignee {
        w.add("NOT EXISTS (SELECT 1 FROM issue_assignees a WHERE a.issue_id = i.id)", []);
    }
    if filter.no_label {
        w.add("NOT EXISTS (SELECT 1 FROM issue_labels l WHERE l.issue_id = i.id)", []);
    }
    if let Some(raw) = filter.text.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
        let number = raw.trim_start_matches('#').parse::<i64>().ok();
        match (fts_query(raw), number) {
            (Some(q), Some(n)) => w.add(
                "(i.number = ? OR i.rowid IN (SELECT rowid FROM issues_fts WHERE issues_fts MATCH ?))",
                [Value::Integer(n), Value::Text(q)],
            ),
            (Some(q), None) => {
                w.add("i.rowid IN (SELECT rowid FROM issues_fts WHERE issues_fts MATCH ?)", [Value::Text(q)])
            }
            (None, Some(n)) => w.add("i.number = ?", [Value::Integer(n)]),
            (None, None) => {}
        }
    }
    w
}

fn order_by(sort: SortKey) -> &'static str {
    match sort {
        SortKey::Updated => "ORDER BY i.updated_at DESC",
        SortKey::Created => "ORDER BY i.created_at DESC",
        SortKey::Oldest => "ORDER BY i.created_at ASC",
        SortKey::Comments => "ORDER BY i.comment_count DESC, i.updated_at DESC",
        SortKey::Reactions => "ORDER BY i.reaction_count DESC, i.updated_at DESC",
        SortKey::Repo => "ORDER BY lower(r.full_name) ASC, i.updated_at DESC",
        SortKey::Closed => "ORDER BY i.closed_at IS NULL, i.closed_at DESC, i.updated_at DESC",
        SortKey::LeastUpdated => "ORDER BY i.updated_at ASC",
    }
}

impl Store {
    pub fn apply_issues(
        &self,
        records: &[IssueRecord],
        repo_full_name: &str,
        ctx: &ApplyContext<'_>,
    ) -> Result<Vec<SweepEvent>> {
        self.with_tx(|tx| {
            let mut events = Vec::new();
            for rec in records {
                events.extend(apply_issue(tx, rec, repo_full_name, ctx)?);
            }
            Ok(events)
        })
    }

    pub fn upsert_issue_record(&self, rec: &IssueRecord) -> Result<()> {
        let now = now_iso();
        self.with_tx(|tx| upsert_issue(tx, rec, &now))
    }

    pub fn add_assignee_local(&self, issue_id: &str, actor: &Actor) -> Result<()> {
        self.with_tx(|tx| {
            let json: Option<String> = tx
                .query_row("SELECT assignees_json FROM issues WHERE id = ?1", params![issue_id], |row| {
                    row.get(0)
                })
                .optional()?;
            let mut list: Vec<Actor> = json.and_then(|j| serde_json::from_str(&j).ok()).unwrap_or_default();
            if !list.iter().any(|a| a.login.eq_ignore_ascii_case(&actor.login)) {
                list.push(actor.clone());
            }
            tx.execute(
                "UPDATE issues SET assignees_json = ?2 WHERE id = ?1",
                params![issue_id, serde_json::to_string(&list)?],
            )?;
            tx.execute(
                "INSERT OR IGNORE INTO issue_assignees (issue_id, login) VALUES (?1, ?2)",
                params![issue_id, actor.login],
            )?;
            tx.execute("DELETE FROM details WHERE issue_id = ?1", params![issue_id])?;
            Ok(())
        })
    }

    pub fn add_label_local(&self, issue_id: &str, label: &Label) -> Result<()> {
        self.with_tx(|tx| {
            let json: Option<String> = tx
                .query_row("SELECT labels_json FROM issues WHERE id = ?1", params![issue_id], |row| {
                    row.get(0)
                })
                .optional()?;
            let mut list: Vec<Label> = json.and_then(|j| serde_json::from_str(&j).ok()).unwrap_or_default();
            if !list.iter().any(|l| l.name.eq_ignore_ascii_case(&label.name)) {
                list.push(label.clone());
            }
            tx.execute(
                "UPDATE issues SET labels_json = ?2 WHERE id = ?1",
                params![issue_id, serde_json::to_string(&list)?],
            )?;
            tx.execute(
                "INSERT OR IGNORE INTO issue_labels (issue_id, name, color) VALUES (?1, ?2, ?3)",
                params![issue_id, label.name, label.color],
            )?;
            tx.execute("DELETE FROM details WHERE issue_id = ?1", params![issue_id])?;
            Ok(())
        })
    }

    pub fn set_state_local(&self, issue_id: &str, state: &str, reason: Option<&str>) -> Result<()> {
        let now = now_iso();
        self.with_tx(|tx| {
            tx.execute(
                "UPDATE issues SET state = ?2, state_reason = ?3, closed_at = CASE WHEN ?2 = 'CLOSED' THEN ?4 ELSE NULL END WHERE id = ?1",
                params![issue_id, state, reason, now],
            )?;
            tx.execute("DELETE FROM details WHERE issue_id = ?1", params![issue_id])?;
            Ok(())
        })
    }

    pub fn close_missing_open(&self, repo_id: &str, seen_ids: &[String]) -> Result<usize> {
        self.with_tx(|tx| {
            tx.execute("CREATE TEMP TABLE IF NOT EXISTS seen_ids (id TEXT PRIMARY KEY)", [])?;
            tx.execute("DELETE FROM seen_ids", [])?;
            for id in seen_ids {
                tx.execute("INSERT OR IGNORE INTO seen_ids (id) VALUES (?1)", params![id])?;
            }
            let changed = tx.execute(
                "UPDATE issues SET state = 'CLOSED' WHERE repo_id = ?1 AND state = 'OPEN' AND id NOT IN (SELECT id FROM seen_ids)",
                params![repo_id],
            )?;
            tx.execute("DELETE FROM seen_ids", [])?;
            Ok(changed)
        })
    }

    pub fn list_issues(
        &self,
        filter: &IssueFilter,
        viewer: &str,
        stale_days: u32,
        limit: i64,
        offset: i64,
    ) -> Result<IssuePage> {
        let now = now_iso();
        let w = build_where(filter, viewer, stale_days);
        self.with(|conn| {
            let mut params = vec![Value::Text(now.clone())];
            params.extend(w.params.iter().cloned());
            let count_sql = format!("SELECT COUNT(*) {SUMMARY_FROM} {}", w.sql());
            let total: i64 = conn.query_row(&count_sql, params_from_iter(params.iter()), |row| row.get(0))?;
            let sql = format!(
                "SELECT {SUMMARY_COLUMNS} {SUMMARY_FROM} {} {} LIMIT ? OFFSET ?",
                w.sql(),
                order_by(filter.sort)
            );
            params.push(Value::Integer(limit));
            params.push(Value::Integer(offset));
            let mut stmt = conn.prepare(&sql)?;
            let items = stmt
                .query_map(params_from_iter(params.iter()), |row| summary_from_row(row, viewer))?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(IssuePage { items, total })
        })
    }

    pub fn issue_ids(&self, filter: &IssueFilter, viewer: &str, stale_days: u32) -> Result<Vec<String>> {
        let now = now_iso();
        let w = build_where(filter, viewer, stale_days);
        self.with(|conn| {
            let mut params = vec![Value::Text(now)];
            params.extend(w.params.iter().cloned());
            let sql = format!("SELECT i.id {SUMMARY_FROM} {}", w.sql());
            let mut stmt = conn.prepare(&sql)?;
            let ids = stmt
                .query_map(params_from_iter(params.iter()), |row| row.get(0))?
                .collect::<rusqlite::Result<Vec<String>>>()?;
            Ok(ids)
        })
    }

    pub fn get_issue(&self, id: &str, viewer: &str) -> Result<IssueSummary> {
        let now = now_iso();
        self.with(|conn| {
            let sql = format!("SELECT {SUMMARY_COLUMNS} {SUMMARY_FROM} WHERE i.id = ?");
            conn.query_row(&sql, params![now, id], |row| summary_from_row(row, viewer))
                .optional()?
                .ok_or_else(|| Error::NotFound(format!("issue {id}")))
        })
    }

    pub fn issue_repo_id(&self, id: &str) -> Result<String> {
        self.with(|conn| {
            conn.query_row("SELECT repo_id FROM issues WHERE id = ?1", params![id], |row| row.get(0))
                .optional()?
                .ok_or_else(|| Error::NotFound(format!("issue {id}")))
        })
    }

    pub fn lens_counts(&self, viewer: &str, stale_days: u32) -> Result<Vec<LensCount>> {
        Lens::ALL
            .iter()
            .map(|lens| {
                let filter = IssueFilter { lens: *lens, ..Default::default() };
                let now = now_iso();
                let w = build_where(&filter, viewer, stale_days);
                self.with(|conn| {
                    let mut params = vec![Value::Text(now)];
                    params.extend(w.params.iter().cloned());
                    let sql = format!("SELECT COUNT(*) {SUMMARY_FROM} {}", w.sql());
                    let count: i64 =
                        conn.query_row(&sql, params_from_iter(params.iter()), |row| row.get(0))?;
                    Ok(LensCount { lens: *lens, count })
                })
            })
            .collect()
    }

    pub fn mark_read(&self, ids: &[String]) -> Result<()> {
        let now = now_iso();
        self.with_tx(|tx| {
            for id in ids {
                mark_seen_tx(tx, id, &now)?;
            }
            Ok(())
        })
    }

    pub fn mark_unread(&self, ids: &[String]) -> Result<()> {
        self.with_tx(|tx| {
            for id in ids {
                tx.execute("DELETE FROM read_state WHERE issue_id = ?1", params![id])?;
            }
            Ok(())
        })
    }

    pub fn snooze(&self, ids: &[String], until: &str) -> Result<()> {
        self.with_tx(|tx| {
            for id in ids {
                tx.execute(
                    "INSERT INTO snoozes (issue_id, until) VALUES (?1, ?2) ON CONFLICT(issue_id) DO UPDATE SET until = excluded.until",
                    params![id, until],
                )?;
            }
            Ok(())
        })
    }

    pub fn unsnooze(&self, ids: &[String]) -> Result<()> {
        self.with_tx(|tx| {
            for id in ids {
                tx.execute("DELETE FROM snoozes WHERE issue_id = ?1", params![id])?;
            }
            Ok(())
        })
    }

    pub fn wake_snoozes(&self) -> Result<Vec<String>> {
        let now = now_iso();
        self.with_tx(|tx| {
            let ids = {
                let mut stmt = tx.prepare("SELECT issue_id FROM snoozes WHERE until <= ?1")?;
                stmt.query_map(params![now], |row| row.get(0))?.collect::<rusqlite::Result<Vec<String>>>()?
            };
            for id in &ids {
                tx.execute("DELETE FROM read_state WHERE issue_id = ?1", params![id])?;
                tx.execute("DELETE FROM snoozes WHERE issue_id = ?1", params![id])?;
            }
            Ok(ids)
        })
    }

    pub fn save_detail(&self, detail: &IssueDetail) -> Result<()> {
        let json = serde_json::to_string(detail)?;
        self.with(|conn| {
            conn.execute(
                "INSERT INTO details (issue_id, json, fetched_at) VALUES (?1, ?2, ?3)
                 ON CONFLICT(issue_id) DO UPDATE SET json = excluded.json, fetched_at = excluded.fetched_at",
                params![detail.summary.id, json, detail.fetched_at],
            )?;
            Ok(())
        })
    }

    pub fn load_detail(&self, id: &str) -> Result<Option<IssueDetail>> {
        self.with(|conn| {
            let json: Option<String> = conn
                .query_row("SELECT json FROM details WHERE issue_id = ?1", params![id], |row| row.get(0))
                .optional()?;
            Ok(json.and_then(|j| serde_json::from_str(&j).ok()))
        })
    }

    pub fn record_events(&self, events: &[SweepEvent]) -> Result<()> {
        self.with_tx(|tx| {
            for e in events {
                tx.execute(
                    "INSERT INTO events (kind, issue_id, repo_full_name, number, title, actor, at, mentions_viewer) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                    params![e.kind.as_str(), e.issue_id, e.repo_full_name, e.number, e.title, e.actor, e.at, e.mentions_viewer],
                )?;
            }
            tx.execute(
                "DELETE FROM events WHERE id NOT IN (SELECT id FROM events ORDER BY at DESC LIMIT 2000)",
                [],
            )?;
            Ok(())
        })
    }

    pub fn recent_events(&self, limit: i64) -> Result<Vec<ActivityEntry>> {
        self.with(|conn| {
            let mut stmt = conn.prepare(
                "SELECT id, kind, issue_id, repo_full_name, number, title, actor, at, mentions_viewer FROM events ORDER BY at DESC, id DESC LIMIT ?1",
            )?;
            let rows = stmt.query_map(params![limit], |row| {
                Ok(ActivityEntry {
                    id: row.get(0)?,
                    event: SweepEvent {
                        kind: SweepEventKind::parse(&row.get::<_, String>(1)?),
                        issue_id: row.get(2)?,
                        repo_full_name: row.get(3)?,
                        number: row.get(4)?,
                        title: row.get(5)?,
                        actor: row.get(6)?,
                        at: row.get(7)?,
                        mentions_viewer: row.get(8)?,
                    },
                })
            })?;
            Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
        })
    }

    pub fn facets(&self) -> Result<Facets> {
        self.with(|conn| {
            let collect = |sql: &str| -> Result<Vec<Facet>> {
                let mut stmt = conn.prepare(sql)?;
                let rows = stmt.query_map([], |row| {
                    Ok(Facet { value: row.get(0)?, color: row.get(1)?, count: row.get(2)? })
                })?;
                Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
            };
            Ok(Facets {
                labels: collect(
                    "SELECT l.name, MAX(l.color), COUNT(*) FROM issue_labels l JOIN issues i ON i.id = l.issue_id WHERE i.state = 'OPEN' GROUP BY lower(l.name) ORDER BY COUNT(*) DESC LIMIT 300",
                )?,
                authors: collect(
                    "SELECT author_login, NULL, COUNT(*) FROM issues WHERE author_login IS NOT NULL GROUP BY lower(author_login) ORDER BY COUNT(*) DESC LIMIT 200",
                )?,
                assignees: collect(
                    "SELECT a.login, NULL, COUNT(*) FROM issue_assignees a JOIN issues i ON i.id = a.issue_id WHERE i.state = 'OPEN' GROUP BY lower(a.login) ORDER BY COUNT(*) DESC LIMIT 200",
                )?,
                owners: collect(
                    "SELECT owner, NULL, COUNT(*) FROM repos WHERE present = 1 GROUP BY lower(owner) ORDER BY COUNT(*) DESC",
                )?,
                milestones: collect(
                    "SELECT milestone, NULL, COUNT(*) FROM issues WHERE milestone IS NOT NULL AND milestone != '' GROUP BY lower(milestone) ORDER BY COUNT(*) DESC LIMIT 100",
                )?,
            })
        })
    }

    pub fn overview(&self, viewer: &str, stale_days: u32) -> Result<Overview> {
        let counts = self.lens_counts(viewer, stale_days)?;
        let count = |lens: Lens| counts.iter().find(|c| c.lens == lens).map(|c| c.count).unwrap_or(0);
        let viewer_lc = viewer.to_lowercase();
        let now = now_iso();
        let since = iso_days_ago(181);
        self.with(|conn| {
            let repos_tracked: i64 =
                conn.query_row("SELECT COUNT(*) FROM repos WHERE present = 1 AND excluded = 0", [], |r| r.get(0))?;
            let repos_with_issues: i64 = conn.query_row(
                "SELECT COUNT(DISTINCT repo_id) FROM issues i JOIN repos r ON r.id = i.repo_id WHERE i.state = 'OPEN' AND r.present = 1 AND r.excluded = 0",
                [],
                |r| r.get(0),
            )?;
            let closed_recent: i64 = conn.query_row(
                "SELECT COUNT(*) FROM issues i JOIN repos r ON r.id = i.repo_id WHERE i.state = 'CLOSED' AND i.closed_at >= ?1 AND r.present = 1 AND r.excluded = 0",
                params![iso_days_ago(30)],
                |r| r.get(0),
            )?;
            let mut stmt = conn.prepare(&format!(
                "SELECT r.id, r.full_name,
                   SUM(CASE WHEN i.state = 'OPEN' THEN 1 ELSE 0 END),
                   SUM(CASE WHEN {UNREAD_SQL} AND sn.issue_id IS NULL THEN 1 ELSE 0 END),
                   SUM(CASE WHEN {} THEN 1 ELSE 0 END),
                   MIN(CASE WHEN i.state = 'OPEN' THEN i.created_at END)
                 FROM issues i JOIN repos r ON r.id = i.repo_id
                 LEFT JOIN read_state rs ON rs.issue_id = i.id
                 LEFT JOIN snoozes sn ON sn.issue_id = i.id AND sn.until > ?3
                 WHERE r.present = 1 AND r.excluded = 0
                 GROUP BY r.id
                 HAVING SUM(CASE WHEN i.state = 'OPEN' THEN 1 ELSE 0 END) > 0
                 ORDER BY 3 DESC, 4 DESC LIMIT 12",
                needs_reply_sql("?1", "?2")
            ))?;
            let top_repos = stmt
                .query_map(params![viewer_lc, viewer_lc, now], |row| {
                    Ok(RepoStat {
                        repo_id: row.get(0)?,
                        full_name: row.get(1)?,
                        open: row.get(2)?,
                        unread: row.get(3)?,
                        needs_reply: row.get(4)?,
                        oldest_open_at: row.get(5)?,
                    })
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;

            let mut days_stmt = conn.prepare(
                "WITH opened AS (SELECT substr(created_at, 1, 10) d, COUNT(*) c FROM issues WHERE created_at >= ?1 GROUP BY d),
                      closed AS (SELECT substr(closed_at, 1, 10) d, COUNT(*) c FROM issues WHERE closed_at >= ?1 GROUP BY d),
                      act AS (SELECT substr(at, 1, 10) d, COUNT(*) c FROM events WHERE at >= ?1 GROUP BY d),
                      upd AS (SELECT substr(updated_at, 1, 10) d, COUNT(*) c FROM issues WHERE updated_at >= ?1 GROUP BY d),
                      days AS (SELECT d FROM opened UNION SELECT d FROM closed UNION SELECT d FROM act UNION SELECT d FROM upd)
                 SELECT days.d, COALESCE(opened.c, 0), COALESCE(closed.c, 0), COALESCE(act.c, 0) + COALESCE(upd.c, 0)
                 FROM days LEFT JOIN opened ON opened.d = days.d LEFT JOIN closed ON closed.d = days.d
                   LEFT JOIN act ON act.d = days.d LEFT JOIN upd ON upd.d = days.d
                 ORDER BY days.d",
            )?;
            let days = days_stmt
                .query_map(params![since], |row| {
                    Ok(DayCount { day: row.get(0)?, opened: row.get(1)?, closed: row.get(2)?, activity: row.get(3)? })
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;

            let mut oldest_stmt = conn.prepare(&format!(
                "SELECT i.id, r.full_name, i.number, i.title, COALESCE(i.last_comment_at, i.created_at) AS waiting
                 FROM issues i JOIN repos r ON r.id = i.repo_id
                 LEFT JOIN snoozes sn ON sn.issue_id = i.id AND sn.until > ?3
                 WHERE r.present = 1 AND r.excluded = 0 AND r.muted = 0 AND sn.issue_id IS NULL AND {}
                 ORDER BY waiting ASC LIMIT 8",
                needs_reply_sql("?1", "?2")
            ))?;
            let oldest_unanswered = oldest_stmt
                .query_map(params![viewer_lc, viewer_lc, now], |row| {
                    Ok(IssueRef {
                        id: row.get(0)?,
                        repo_full_name: row.get(1)?,
                        number: row.get(2)?,
                        title: row.get(3)?,
                        at: row.get(4)?,
                    })
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;

            Ok(Overview {
                total_open: count(Lens::Open),
                total_closed: count(Lens::Closed),
                closed_recent,
                total_unread: count(Lens::Inbox),
                needs_reply: count(Lens::NeedsReply),
                assigned: count(Lens::Assigned),
                stale: count(Lens::Stale),
                repos_tracked,
                repos_with_issues,
                top_repos,
                days,
                oldest_unanswered,
            })
        })
    }
}
