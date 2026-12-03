use zis_model::{ChecksState, ItemKind, StateFilter, StateReason};

use crate::lexer::{is_number_ref, lex, looks_like_unknown_qualifier};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SortKey {
    Updated,
    Created,
    Oldest,
    Closed,
    LeastUpdated,
    Comments,
    Reactions,
    Repo,
    Activity,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RangeField {
    Updated,
    Created,
    Closed,
    Comments,
    Reactions,
}

impl RangeField {
    pub fn is_count(self) -> bool {
        matches!(self, RangeField::Comments | RangeField::Reactions)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RangeOp {
    Lt,
    Gt,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Range {
    pub field: RangeField,
    pub op: RangeOp,
    pub value: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PlannedFilter {
    Today,
    Overdue,
    Week,
    Any,
    None,
    Day(String),
}

pub fn is_day(v: &str) -> bool {
    let b = v.as_bytes();
    b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && b.iter().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}

pub fn parse_planned(v: &str) -> Option<PlannedFilter> {
    Some(match v.to_ascii_lowercase().as_str() {
        "today" => PlannedFilter::Today,
        "overdue" | "late" => PlannedFilter::Overdue,
        "week" => PlannedFilter::Week,
        "any" | "yes" => PlannedFilter::Any,
        "none" | "no" => PlannedFilter::None,
        d if is_day(d) => PlannedFilter::Day(d.to_string()),
        _ => return None,
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReviewFilter {
    Requested,
    Approved,
    ChangesRequested,
    Required,
    None,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ListFilter {
    pub include: Vec<String>,
    pub groups: Vec<Vec<String>>,
    pub exclude: Vec<String>,
}

impl ListFilter {
    pub fn is_empty(&self) -> bool {
        self.include.is_empty() && self.exclude.is_empty()
    }

    fn add(&mut self, negated: bool, values: Vec<String>) {
        if negated {
            self.exclude.extend(values);
        } else if !values.is_empty() {
            self.include.extend(values.iter().cloned());
            self.groups.push(values);
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Query {
    pub state: Option<StateFilter>,
    pub merged: bool,
    pub kind: Option<ItemKind>,
    pub repos: ListFilter,
    pub owners: ListFilter,
    pub labels: ListFilter,
    pub assignees: ListFilter,
    pub authors: ListFilter,
    pub involves: ListFilter,
    pub milestones: ListFilter,
    pub reasons: Vec<StateReason>,
    pub unread: bool,
    pub needs_reply: bool,
    pub mentioned: bool,
    pub snoozed: bool,
    pub draft: Option<bool>,
    pub no_assignee: bool,
    pub no_label: bool,
    pub no_comments: bool,
    pub no_milestone: bool,
    pub review: Vec<ReviewFilter>,
    pub checks: Option<ChecksState>,
    pub ranges: Vec<Range>,
    pub numbers: Vec<i64>,
    pub text: Option<String>,
    pub sort: Option<SortKey>,
    pub planned: Vec<(PlannedFilter, bool)>,
    pub has_note: Option<bool>,
}

impl Query {
    pub fn names_repo(&self) -> bool {
        !self.repos.include.is_empty()
    }
}

#[derive(Debug, Clone, Default)]
pub struct Parsed {
    pub query: Query,
    pub errors: Vec<String>,
}

fn split_values(value: &str) -> Vec<String> {
    value.split(',').map(str::trim).filter(|v| !v.is_empty()).map(str::to_string).collect()
}

pub fn parse_sort(value: &str) -> Option<SortKey> {
    Some(match value.to_ascii_lowercase().as_str() {
        "updated" | "recent" => SortKey::Updated,
        "created" | "newest" => SortKey::Created,
        "oldest" => SortKey::Oldest,
        "closed" => SortKey::Closed,
        "least-updated" | "stale" => SortKey::LeastUpdated,
        "comments" => SortKey::Comments,
        "reactions" => SortKey::Reactions,
        "repo" => SortKey::Repo,
        "activity" => SortKey::Activity,
        _ => return None,
    })
}

pub fn parse_range(field: RangeField, value: &str) -> Option<Range> {
    let v = value.trim();
    let mut chars = v.chars();
    let op = match chars.next()? {
        '<' => RangeOp::Lt,
        '>' => RangeOp::Gt,
        _ => return None,
    };
    let rest = chars.as_str().trim_start_matches('=').trim();
    let digits_end = rest.find(|c: char| !c.is_ascii_digit()).unwrap_or(rest.len());
    if digits_end == 0 {
        return None;
    }
    let amount: i64 = rest[..digits_end].parse().ok()?;
    let unit = rest[digits_end..].trim().to_ascii_lowercase();
    let multiplier = if field.is_count() {
        if !unit.is_empty() {
            return None;
        }
        1
    } else {
        match unit.as_str() {
            "" | "d" => 1,
            "w" => 7,
            "m" => 30,
            "y" => 365,
            _ => return None,
        }
    };
    Some(Range { field, op, value: amount.saturating_mul(multiplier) })
}

fn range_field(key: &str) -> Option<RangeField> {
    Some(match key {
        "updated" => RangeField::Updated,
        "created" => RangeField::Created,
        "closed" => RangeField::Closed,
        "comments" => RangeField::Comments,
        "reactions" => RangeField::Reactions,
        _ => return None,
    })
}

const IS_VALUES: &[&str] = &[
    "open",
    "closed",
    "merged",
    "all",
    "any",
    "both",
    "unread",
    "needs-reply",
    "mentioned",
    "snoozed",
    "draft",
    "ready",
    "issue",
    "pr",
];

pub fn validate(key: &str, value: &str) -> Result<(), String> {
    let values = split_values(value);
    if values.is_empty() {
        return Err(format!("{key}: needs a value"));
    }
    let bad = |v: &str| Err(format!("{key}:{v} is not a known value"));
    for v in &values {
        let lower = v.to_ascii_lowercase();
        match key {
            "is" if !IS_VALUES.contains(&lower.as_str()) => return bad(v),
            "type" if !matches!(lower.as_str(), "issue" | "issues" | "pr" | "prs" | "pull" | "pulls") => {
                return bad(v);
            }
            "no" if !matches!(
                lower.as_str(),
                "assignee" | "label" | "comment" | "comments" | "milestone" | "review" | "plan"
            ) =>
            {
                return bad(v);
            }
            "reason" if StateReason::parse(&lower).is_none() => return bad(v),
            "review"
                if !matches!(
                    lower.as_str(),
                    "requested" | "approved" | "changes" | "changes-requested" | "required" | "none"
                ) =>
            {
                return bad(v);
            }
            "checks"
                if !matches!(lower.as_str(), "failing" | "failure" | "passing" | "success" | "pending") =>
            {
                return bad(v);
            }
            "sort" if parse_sort(&lower).is_none() => return bad(v),
            "planned" if parse_planned(&lower).is_none() => {
                return Err(format!(
                    "{key}:{v} should be today, overdue, week, any, none or a date like 2026-12-24"
                ));
            }
            "has" if lower != "note" => return bad(v),
            k => {
                if let Some(field) = range_field(k)
                    && parse_range(field, v).is_none()
                {
                    return Err(format!("{key}:{v} should look like <7d or >30d"));
                }
            }
        }
    }
    Ok(())
}

pub fn parse(input: &str) -> Parsed {
    let mut query = Query::default();
    let mut errors = Vec::new();
    let mut text = Vec::new();

    for lexeme in lex(input) {
        let Some(key) = lexeme.key.as_deref() else {
            if is_number_ref(&lexeme.value) {
                if let Ok(n) = lexeme.value[1..].parse() {
                    query.numbers.push(n);
                }
            } else {
                if looks_like_unknown_qualifier(&lexeme.value) {
                    let k = lexeme.value.trim_start_matches('-').split(':').next().unwrap_or_default();
                    errors.push(format!("{k}: is not a filter, searching it as text"));
                }
                text.push(lexeme.value);
            }
            continue;
        };
        if let Err(e) = validate(key, &lexeme.value) {
            errors.push(e);
        }
        let values = split_values(&lexeme.value);
        let neg = lexeme.negated;
        let list = |f: &mut ListFilter, values: Vec<String>| f.add(neg, values);
        match key {
            "repo" => list(&mut query.repos, values),
            "owner" => list(&mut query.owners, values),
            "label" => list(&mut query.labels, values),
            "assignee" => list(&mut query.assignees, values),
            "author" => list(&mut query.authors, values),
            "involves" => list(&mut query.involves, values),
            "milestone" => list(&mut query.milestones, values),
            "reason" => query.reasons.extend(values.iter().filter_map(|v| StateReason::parse(v))),
            "type" => {
                for v in values {
                    match v.to_ascii_lowercase().as_str() {
                        "issue" | "issues" => query.kind = Some(ItemKind::Issue),
                        "pr" | "prs" | "pull" | "pulls" => query.kind = Some(ItemKind::Pr),
                        _ => {}
                    }
                }
            }
            "is" => {
                for v in values {
                    match v.to_ascii_lowercase().as_str() {
                        "open" => query.state = Some(StateFilter::Open),
                        "closed" => query.state = Some(StateFilter::Closed),
                        "merged" => {
                            query.state = Some(StateFilter::Closed);
                            query.merged = true;
                            query.kind = Some(ItemKind::Pr);
                        }
                        "all" | "any" | "both" => query.state = Some(StateFilter::All),
                        "unread" => query.unread = !neg,
                        "needs-reply" => query.needs_reply = !neg,
                        "mentioned" => query.mentioned = !neg,
                        "snoozed" => query.snoozed = !neg,
                        "draft" => {
                            query.draft = Some(!neg);
                            query.kind = Some(ItemKind::Pr);
                        }
                        "ready" => {
                            query.draft = Some(neg);
                            query.kind = Some(ItemKind::Pr);
                        }
                        "issue" => query.kind = Some(ItemKind::Issue),
                        "pr" => query.kind = Some(ItemKind::Pr),
                        _ => {}
                    }
                }
            }
            "no" => {
                for v in values {
                    match v.to_ascii_lowercase().as_str() {
                        "assignee" => query.no_assignee = true,
                        "label" => query.no_label = true,
                        "comment" | "comments" => query.no_comments = true,
                        "milestone" => query.no_milestone = true,
                        "review" => query.review.push(ReviewFilter::None),
                        "plan" => query.planned.push((PlannedFilter::None, false)),
                        _ => {}
                    }
                }
            }
            "review" => {
                for v in values {
                    let f = match v.to_ascii_lowercase().as_str() {
                        "requested" => ReviewFilter::Requested,
                        "approved" => ReviewFilter::Approved,
                        "changes" | "changes-requested" => ReviewFilter::ChangesRequested,
                        "required" => ReviewFilter::Required,
                        "none" => ReviewFilter::None,
                        _ => continue,
                    };
                    query.review.push(f);
                }
                query.kind = Some(ItemKind::Pr);
            }
            "checks" => {
                for v in values {
                    query.checks = match v.to_ascii_lowercase().as_str() {
                        "failing" | "failure" => Some(ChecksState::Failure),
                        "passing" | "success" => Some(ChecksState::Success),
                        "pending" => Some(ChecksState::Pending),
                        _ => query.checks,
                    };
                }
                query.kind = Some(ItemKind::Pr);
            }
            "sort" => {
                if let Some(s) = values.first().and_then(|v| parse_sort(v)) {
                    query.sort = Some(s);
                }
            }
            "planned" => {
                query.planned.extend(values.iter().filter_map(|v| parse_planned(v)).map(|p| (p, neg)));
            }
            "has" => {
                if values.iter().any(|v| v.eq_ignore_ascii_case("note")) {
                    query.has_note = Some(!neg);
                }
            }
            other => {
                if let Some(field) = range_field(other) {
                    query.ranges.extend(values.iter().filter_map(|v| parse_range(field, v)));
                }
            }
        }
    }

    let joined = text.join(" ").trim().to_string();
    if !joined.is_empty() {
        query.text = Some(joined);
    }
    Parsed { query, errors }
}
