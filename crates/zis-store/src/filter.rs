use rusqlite::types::Value;
use zis_model::{ChecksState, ItemKind, Lens, QueryCtx, Scope, StateFilter};
use zis_query::{ListFilter, PlannedFilter, Query, RangeField, RangeOp, ReviewFilter, SortKey};

use crate::involves;

pub const ITEM_FROM: &str =
    "items i JOIN repos r ON r.id = i.repo_id LEFT JOIN pr_meta p ON p.item_id = i.id";

pub const VISIBLE: &str = "i.deleted_at IS NULL AND r.present = 1 AND r.excluded = 0";

#[derive(Debug, Clone)]
pub struct Env {
    pub now: i64,
    pub stale_days: i64,
    pub count_edits: bool,
    pub today: String,
}

impl Env {
    pub fn from_settings(s: &zis_model::Settings, now: i64) -> Self {
        Env {
            now,
            stale_days: s.stale_days,
            count_edits: s.count_edits_as_unread,
            today: crate::local_day(now),
        }
    }

    fn unread(&self) -> &'static str {
        if self.count_edits { "i.unread_kind IN (1, 2, 3)" } else { "i.unread_kind IN (1, 2)" }
    }
}

#[derive(Debug, Clone, Default)]
pub struct Sql {
    pub clauses: Vec<String>,
    pub params: Vec<Value>,
}

impl Sql {
    fn push(&mut self, clause: impl Into<String>) {
        self.clauses.push(clause.into());
    }

    fn bind(&mut self, v: impl Into<Value>) -> &'static str {
        self.params.push(v.into());
        "?"
    }

    pub fn where_sql(&self) -> String {
        if self.clauses.is_empty() { "1".into() } else { self.clauses.join(" AND ") }
    }
}

fn not_snoozed(env: &Env, sql: &mut Sql) -> String {
    let p = sql.bind(env.now);
    format!("(i.snoozed_until IS NULL OR i.snoozed_until <= {p})")
}

const NOT_MUTED: &str = "(r.muted = 0 AND i.muted = 0)";

const CALLED_IN: i64 =
    involves::ASSIGNED | involves::MENTIONED | involves::TEAM_MENTIONED | involves::REVIEW_REQUESTED;

pub fn waits_on_me(kind: ItemKind, inv: i64, comment_count: i64, only_mine: bool) -> bool {
    let authored = inv & involves::AUTHOR != 0;
    let answered_mine = authored && kind == ItemKind::Issue && comment_count > 0;
    if only_mine { answered_mine || inv & CALLED_IN != 0 } else { !authored || answered_mine }
}

fn waits_on_me_sql() -> String {
    let author = involves::AUTHOR;
    format!(
        "(CASE WHEN r.only_mine = 1
              THEN ((i.involves & {author}) != 0 AND i.kind = 'issue' AND i.comment_count > 0)
                   OR (i.involves & {CALLED_IN}) != 0
              ELSE (i.involves & {author}) = 0 OR (i.kind = 'issue' AND i.comment_count > 0) END)"
    )
}

pub fn lens_clause(lens: Lens, env: &Env, sql: &mut Sql) {
    match lens {
        Lens::Inbox => {
            let ns = not_snoozed(env, sql);
            sql.push(format!(
                "{} AND {ns} AND ({NOT_MUTED} OR (i.involves & {}) != 0)",
                env.unread(),
                involves::MENTIONED | involves::REVIEW_REQUESTED
            ));
        }
        Lens::Review => {
            let ns = not_snoozed(env, sql);
            sql.push(format!(
                "i.kind = 'pr' AND (i.involves & {}) != 0 AND {ns}",
                involves::REVIEW_REQUESTED | involves::TEAM_REVIEW_REQUESTED
            ));
        }
        Lens::Assigned => {
            let ns = not_snoozed(env, sql);
            sql.push(format!("(i.involves & {}) != 0 AND {ns}", involves::ASSIGNED));
        }
        Lens::Mentioned => {
            let ns = not_snoozed(env, sql);
            sql.push(format!(
                "(i.involves & {}) != 0 AND {ns}",
                involves::MENTIONED | involves::TEAM_MENTIONED
            ));
        }
        Lens::NeedsReply => {
            let ns = not_snoozed(env, sql);
            sql.push(format!("i.last_actor_is_me = 0 AND {} AND {ns} AND {NOT_MUTED}", waits_on_me_sql()));
        }
        Lens::Created => sql.push(format!("(i.involves & {}) != 0", involves::AUTHOR)),
        Lens::Stale => {
            let p = sql.bind(env.now - env.stale_days * 86_400_000);
            sql.push(format!("i.updated_at < {p}"));
        }
        Lens::Snoozed => {
            let p = sql.bind(env.now);
            sql.push(format!("i.snoozed_until > {p}"));
        }
        Lens::Today => {
            let p = sql.bind(env.today.clone());
            let ns = not_snoozed(env, sql);
            sql.push(format!(
                "EXISTS (SELECT 1 FROM plans pl2 WHERE pl2.item_id = i.id AND pl2.day IS NOT NULL AND pl2.day <= {p}) AND {ns}"
            ));
        }
        Lens::Open | Lens::Closed | Lens::All => {}
    }
}

pub fn state_clause(state: StateFilter, merged: bool, sql: &mut Sql) {
    match state {
        StateFilter::Open => sql.push("i.state = 'open'"),
        StateFilter::Closed if merged => sql.push("i.state = 'merged'"),
        StateFilter::Closed => sql.push("i.state IN ('closed', 'merged')"),
        StateFilter::All => {}
    }
}

fn is_me(v: &str) -> bool {
    matches!(v.to_ascii_lowercase().as_str(), "@me" | "me")
}

fn strip_at(v: &str) -> String {
    v.trim_start_matches('@').to_string()
}

fn list_clause(f: &ListFilter, all_groups: bool, sql: &mut Sql, one: &dyn Fn(&str, &mut Sql) -> String) {
    if all_groups {
        for group in &f.groups {
            let parts: Vec<String> = group.iter().map(|v| one(v, sql)).collect();
            sql.push(format!("({})", parts.join(" OR ")));
        }
    } else if !f.include.is_empty() {
        let parts: Vec<String> = f.include.iter().map(|v| one(v, sql)).collect();
        sql.push(format!("({})", parts.join(" OR ")));
    }
    for v in &f.exclude {
        let part = one(v, sql);
        sql.push(format!("NOT ({part})"));
    }
}

pub fn fts_query(text: &str) -> Option<String> {
    let terms: Vec<String> = text
        .split_whitespace()
        .map(|t| t.trim_matches(|c: char| !c.is_alphanumeric() && c != '_' && c != '-' && c != '.'))
        .filter(|t| !t.is_empty())
        .map(|t| format!("\"{}\"*", t.replace('"', "")))
        .collect();
    (!terms.is_empty()).then(|| terms.join(" "))
}

pub fn query_clauses(q: &Query, env: &Env, sql: &mut Sql) {
    if let Some(kind) = q.kind {
        sql.push(if kind == ItemKind::Pr { "i.kind = 'pr'" } else { "i.kind = 'issue'" });
    }
    list_clause(&q.repos, false, sql, &|v, sql| {
        let a = sql.bind(v.to_lowercase());
        let b = sql.bind(v.to_lowercase());
        format!("(lower(r.owner || '/' || r.name) = {a} OR lower(r.name) = {b})")
    });
    list_clause(&q.owners, false, sql, &|v, sql| {
        let a = sql.bind(v.to_lowercase());
        format!("lower(r.owner) = {a}")
    });
    list_clause(&q.labels, true, sql, &|v, sql| {
        let a = sql.bind(v.to_string());
        format!(
            "EXISTS (SELECT 1 FROM item_labels il JOIN labels l ON l.id = il.label_id
                     WHERE il.item_id = i.id AND l.name = {a} COLLATE NOCASE)"
        )
    });
    list_clause(&q.assignees, true, sql, &|v, sql| {
        if is_me(v) {
            format!("(i.involves & {}) != 0", involves::ASSIGNED)
        } else {
            let a = sql.bind(strip_at(v));
            format!(
                "EXISTS (SELECT 1 FROM item_assignees a WHERE a.item_id = i.id AND a.login = {a} COLLATE NOCASE)"
            )
        }
    });
    list_clause(&q.authors, false, sql, &|v, sql| {
        if is_me(v) {
            format!("(i.involves & {}) != 0", involves::AUTHOR)
        } else {
            let a = sql.bind(strip_at(v));
            format!("i.author_login = {a} COLLATE NOCASE")
        }
    });
    list_clause(&q.involves, false, sql, &|v, sql| {
        if is_me(v) {
            "i.involves != 0".into()
        } else {
            let login = strip_at(v);
            let a = sql.bind(login.clone());
            let b = sql.bind(login.clone());
            let c = sql.bind(login);
            format!(
                "(i.author_login = {a} COLLATE NOCASE
                  OR EXISTS (SELECT 1 FROM item_assignees a WHERE a.item_id = i.id AND a.login = {b} COLLATE NOCASE)
                  OR EXISTS (SELECT 1 FROM comments c WHERE c.item_id = i.id AND c.author = {c} COLLATE NOCASE))"
            )
        }
    });
    list_clause(&q.milestones, false, sql, &|v, sql| {
        let a = sql.bind(v.to_string());
        format!(
            "EXISTS (SELECT 1 FROM milestones m WHERE m.id = i.milestone_id AND m.title = {a} COLLATE NOCASE)"
        )
    });
    if !q.reasons.is_empty() {
        let parts: Vec<String> = q
            .reasons
            .iter()
            .map(|r| {
                let p = sql.bind(r.as_str().to_string());
                format!("i.state_reason = {p}")
            })
            .collect();
        sql.push(format!("({})", parts.join(" OR ")));
    }
    if q.unread {
        sql.push(env.unread());
    }
    if q.needs_reply {
        sql.push(format!("i.state = 'open' AND i.last_actor_is_me = 0 AND {}", waits_on_me_sql()));
    }
    if q.mentioned {
        sql.push(format!("(i.involves & {}) != 0", involves::MENTIONED | involves::TEAM_MENTIONED));
    }
    if q.snoozed {
        let p = sql.bind(env.now);
        sql.push(format!("i.snoozed_until > {p}"));
    }
    if let Some(draft) = q.draft {
        sql.push(if draft { "p.is_draft = 1" } else { "COALESCE(p.is_draft, 0) = 0" });
    }
    if q.no_assignee {
        sql.push("NOT EXISTS (SELECT 1 FROM item_assignees a WHERE a.item_id = i.id)");
    }
    if q.no_label {
        sql.push("NOT EXISTS (SELECT 1 FROM item_labels il WHERE il.item_id = i.id)");
    }
    if q.no_comments {
        sql.push("i.comment_count = 0");
    }
    if q.no_milestone {
        sql.push("i.milestone_id IS NULL");
    }
    if !q.review.is_empty() {
        let parts: Vec<String> = q
            .review
            .iter()
            .map(|r| match r {
                ReviewFilter::Requested => format!(
                    "(i.involves & {}) != 0",
                    involves::REVIEW_REQUESTED | involves::TEAM_REVIEW_REQUESTED
                ),
                ReviewFilter::Approved => "p.review_decision = 'approved'".into(),
                ReviewFilter::ChangesRequested => "p.review_decision = 'changesRequested'".into(),
                ReviewFilter::Required => "p.review_decision = 'reviewRequired'".into(),
                ReviewFilter::None => "p.review_decision IS NULL".into(),
            })
            .collect();
        sql.push(format!("({})", parts.join(" OR ")));
    }
    if let Some(checks) = q.checks {
        let p = sql.bind(
            match checks {
                ChecksState::Failure => "failure",
                ChecksState::Success => "success",
                ChecksState::Pending => "pending",
                ChecksState::Neutral => "neutral",
            }
            .to_string(),
        );
        sql.push(format!("p.checks_state = {p}"));
    }
    for range in &q.ranges {
        let (col, is_time) = match range.field {
            RangeField::Updated => ("i.updated_at", true),
            RangeField::Created => ("i.created_at", true),
            RangeField::Closed => ("i.closed_at", true),
            RangeField::Comments => ("i.comment_count", false),
            RangeField::Reactions => ("i.reaction_count", false),
        };
        if is_time {
            let cutoff = sql.bind(env.now - range.value * 86_400_000);
            match range.op {
                RangeOp::Lt => sql.push(format!("{col} > {cutoff}")),
                RangeOp::Gt => sql.push(format!("{col} < {cutoff}")),
            }
        } else {
            let v = sql.bind(range.value);
            match range.op {
                RangeOp::Lt => sql.push(format!("{col} < {v}")),
                RangeOp::Gt => sql.push(format!("{col} > {v}")),
            }
        }
    }
    if !q.numbers.is_empty() {
        let parts: Vec<String> = q
            .numbers
            .iter()
            .map(|n| {
                let p = sql.bind(*n);
                format!("i.number = {p}")
            })
            .collect();
        sql.push(format!("({})", parts.join(" OR ")));
    }
    for (filter, neg) in &q.planned {
        let clause = match filter {
            PlannedFilter::Today => {
                let p = sql.bind(env.today.clone());
                format!("pl2.day = {p}")
            }
            PlannedFilter::Overdue => {
                let p = sql.bind(env.today.clone());
                format!("pl2.day < {p} AND i.state = 'open'")
            }
            PlannedFilter::Week => {
                let a = sql.bind(env.today.clone());
                let b = sql.bind(crate::add_days(&env.today, 6));
                format!("pl2.day BETWEEN {a} AND {b}")
            }
            PlannedFilter::Day(d) => {
                let p = sql.bind(d.clone());
                format!("pl2.day = {p}")
            }
            PlannedFilter::Any | PlannedFilter::None => "pl2.day IS NOT NULL".into(),
        };
        let exists = format!("EXISTS (SELECT 1 FROM plans pl2 WHERE pl2.item_id = i.id AND {clause})");
        let negate = *neg != matches!(filter, PlannedFilter::None);
        sql.push(if negate { format!("NOT {exists}") } else { exists });
    }
    if let Some(has) = q.has_note {
        let exists = "EXISTS (SELECT 1 FROM plans pl2 WHERE pl2.item_id = i.id AND pl2.note != '')";
        sql.push(if has { exists.to_string() } else { format!("NOT {exists}") });
    }
    if let Some(fts) = q.text.as_deref().and_then(fts_query) {
        let p = sql.bind(fts);
        sql.push(format!("i.id IN (SELECT rowid FROM items_fts WHERE items_fts MATCH {p})"));
    }
}

pub fn scope_clause(scope: Scope, sql: &mut Sql) {
    match scope {
        Scope::Issues => sql.push("i.kind = 'issue'"),
        Scope::Pulls => sql.push("i.kind = 'pr'"),
        Scope::All => {}
    }
}

#[derive(Debug, Clone)]
pub struct Compiled {
    pub sql: Sql,
    pub order_by: String,
    pub query: Query,
}

pub fn order_for(sort: Option<SortKey>, lens: Lens) -> String {
    let key = sort.unwrap_or(match lens {
        Lens::Stale => SortKey::LeastUpdated,
        Lens::Closed => SortKey::Closed,
        _ => SortKey::Updated,
    });
    let base = match key {
        SortKey::Updated => "i.updated_at DESC",
        SortKey::Created => "i.created_at DESC",
        SortKey::Oldest => "i.created_at ASC",
        SortKey::Closed => "i.closed_at IS NULL, i.closed_at DESC",
        SortKey::LeastUpdated => "i.updated_at ASC",
        SortKey::Comments => "i.comment_count DESC, i.updated_at DESC",
        SortKey::Reactions => "i.reaction_count DESC, i.updated_at DESC",
        SortKey::Repo => "lower(r.owner), lower(r.name), i.updated_at DESC",
        SortKey::Activity => "i.last_activity_at DESC",
    };
    format!("{base}, i.id DESC")
}

pub fn compile(ctx: &QueryCtx, env: &Env) -> Compiled {
    compile_with(ctx, env, None, true)
}

pub fn compile_with(
    ctx: &QueryCtx,
    env: &Env,
    state_override: Option<StateFilter>,
    with_lens: bool,
) -> Compiled {
    let parsed = zis_query::parse(&ctx.q);
    let query = parsed.query;
    let mut sql = Sql::default();
    sql.push(VISIBLE);
    scope_clause(ctx.scope, &mut sql);
    if with_lens {
        lens_clause(ctx.lens, env, &mut sql);
    }
    let state = state_override.or(query.state).unwrap_or_else(|| ctx.lens.default_state());
    state_clause(state, query.merged, &mut sql);
    query_clauses(&query, env, &mut sql);
    let order_by = order_for(query.sort, ctx.lens);
    Compiled { sql, order_by, query }
}
