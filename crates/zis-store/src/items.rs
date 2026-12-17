use std::collections::HashMap;

use rusqlite::{Connection, Row, params_from_iter, types::Value};
use zis_model::{
    Actor, ChecksState, ChipCount, ChipSpec, Counts, Facet, Facets, IssueTypeRef, ItemAccess, ItemId,
    ItemKind, ItemPage, ItemRef, ItemState, ItemSummary, Label, Lens, LensCount, Mergeable, MilestoneRef,
    Permission, PlanInfo, PrSummary, QueryCtx, ReviewDecision, Scope, ScopeCounts, StateCounts, StateFilter,
    StateReason, SubIssueProgress, UnreadKind,
};

use crate::{
    Env, ITEM_FROM, Sql, Store, StoreResult, VISIBLE, compile, compile_with, id_array, involves, repo_url,
    snippet,
};

pub const SUMMARY_FROM: &str =
    "items i JOIN repos r ON r.id = i.repo_id LEFT JOIN pr_meta p ON p.item_id = i.id
     LEFT JOIN milestones m ON m.id = i.milestone_id LEFT JOIN plans pl ON pl.item_id = i.id";

pub const SUMMARY_COLS: &str =
    "i.id, i.kind, i.repo_id, r.owner, r.name, r.hue, i.host, i.number, i.title, i.state,
    i.state_reason, i.author_login,
    (SELECT u.avatar_url FROM users u WHERE u.host = i.host AND u.login = i.author_login),
    i.created_at, i.updated_at, i.closed_at, m.node_id, m.number, m.title, i.issue_type,
    i.comment_count, i.reaction_count, i.last_actor, i.last_activity_at, i.body_text, i.last_comment_text,
    i.unread_kind, i.seen_comment_count, i.snoozed_until, i.involves, i.last_actor_is_me, i.locked,
    p.item_id, p.is_draft, p.review_decision, p.checks_state, p.mergeable, p.additions, p.deletions,
    p.changed_files, p.head_ref, p.base_ref, i.parent_ref, i.sub_total, i.sub_completed,
    pl.item_id, pl.day, pl.hide, pl.rank, pl.remind_at, pl.note != '', r.only_mine, r.is_archived,
    (SELECT a.permission FROM repo_access a JOIN accounts x ON x.id = a.account_id
     WHERE a.repo_id = i.repo_id AND x.enabled = 1 AND a.permission IS NOT NULL
     ORDER BY CASE a.permission WHEN 'admin' THEN 0 WHEN 'maintain' THEN 1 WHEN 'write' THEN 2
       WHEN 'triage' THEN 3 ELSE 4 END LIMIT 1),
    i.viewer_can_close, i.viewer_can_reopen";

pub fn item_url(host: &str, full_name: &str, kind: ItemKind, number: i64) -> String {
    let base = repo_url(host, full_name);
    match kind {
        ItemKind::Issue => format!("{base}/issues/{number}"),
        ItemKind::Pr => format!("{base}/pull/{number}"),
    }
}

pub fn row_summary(r: &Row) -> rusqlite::Result<ItemSummary> {
    let kind = ItemKind::parse(&r.get::<_, String>(1)?);
    let owner: String = r.get(3)?;
    let name: String = r.get(4)?;
    let full = format!("{owner}/{name}");
    let hue: Option<i32> = r.get(5)?;
    let host: String = r.get(6)?;
    let number: i64 = r.get(7)?;
    let state = ItemState::parse(&r.get::<_, String>(9)?);
    let author_login: Option<String> = r.get(11)?;
    let author_avatar: Option<String> = r.get(12)?;
    let milestone = match (
        r.get::<_, Option<String>>(16)?,
        r.get::<_, Option<i64>>(17)?,
        r.get::<_, Option<String>>(18)?,
    ) {
        (Some(id), Some(number), Some(title)) => Some(MilestoneRef { id, number, title }),
        _ => None,
    };
    let issue_type: Option<IssueTypeRef> =
        r.get::<_, Option<String>>(19)?.and_then(|j| serde_json::from_str(&j).ok());
    let comment_count: i64 = r.get(20)?;
    let body_text: String = r.get(24)?;
    let last_comment: Option<String> = r.get(25)?;
    let unread_kind: i64 = r.get(26)?;
    let seen_comments: Option<i64> = r.get(27)?;
    let inv: i64 = r.get(29)?;
    let last_actor_is_me: bool = r.get(30)?;
    let unread = match unread_kind {
        1 => UnreadKind::New,
        2 => UnreadKind::Comments,
        3 => UnreadKind::Updated,
        _ => UnreadKind::None,
    };
    let snippet_src = match (&unread, &last_comment) {
        (UnreadKind::Comments, Some(c)) if !c.is_empty() => c.as_str(),
        _ if body_text.is_empty() => last_comment.as_deref().unwrap_or(""),
        _ => body_text.as_str(),
    };
    let pr = match r.get::<_, Option<i64>>(32)? {
        Some(_) => Some(PrSummary {
            draft: r.get(33)?,
            review_decision: r.get::<_, Option<String>>(34)?.as_deref().and_then(ReviewDecision::parse),
            checks: r.get::<_, Option<String>>(35)?.as_deref().and_then(ChecksState::parse),
            mergeable: Mergeable::parse(&r.get::<_, String>(36)?),
            review_requested_me: inv & (involves::REVIEW_REQUESTED | involves::TEAM_REVIEW_REQUESTED) != 0,
            additions: r.get(37)?,
            deletions: r.get(38)?,
            changed_files: r.get(39)?,
            head_ref: r.get(40)?,
            base_ref: r.get(41)?,
        }),
        None => None,
    };
    let parent: Option<ItemRef> = r.get::<_, Option<String>>(42)?.and_then(|j| serde_json::from_str(&j).ok());
    let sub_total: i64 = r.get(43)?;
    let locked: bool = r.get(31)?;
    let permission = r.get::<_, Option<String>>(53)?.as_deref().and_then(Permission::parse);
    let archived: bool = r.get(52)?;
    Ok(ItemSummary {
        id: r.get(0)?,
        kind,
        repo_id: r.get(2)?,
        repo_hue: hue.unwrap_or_else(|| crate::repo_hue(&full)),
        url: item_url(&host, &full, kind, number),
        repo_full_name: full,
        host,
        number,
        title: r.get(8)?,
        state,
        state_reason: r.get::<_, Option<String>>(10)?.as_deref().and_then(StateReason::parse),
        author: author_login.map(|login| Actor { avatar_url: author_avatar.unwrap_or_default(), login }),
        created_at: r.get(13)?,
        updated_at: r.get(14)?,
        closed_at: r.get(15)?,
        labels: Vec::new(),
        assignees: Vec::new(),
        milestone,
        issue_type,
        comment_count,
        reaction_count: r.get(21)?,
        last_actor: r.get(22)?,
        last_activity_at: r.get(23)?,
        snippet: snippet(snippet_src, 240),
        new_comments: match (unread, seen_comments) {
            (UnreadKind::Comments, Some(seen)) => (comment_count - seen).max(0),
            _ => 0,
        },
        unread,
        snoozed_until: r.get(28)?,
        needs_reply: state == ItemState::Open
            && !last_actor_is_me
            && crate::filter::waits_on_me(kind, inv, comment_count, r.get(51)?),
        mentioned: inv & (involves::MENTIONED | involves::TEAM_MENTIONED) != 0,
        following: inv & involves::FOLLOWING != 0,
        locked,
        can: ItemAccess::new(permission, inv & involves::AUTHOR != 0, locked, archived).with_github(
            archived,
            state,
            r.get(54)?,
            r.get(55)?,
        ),
        pr,
        parent,
        sub_issues: (sub_total > 0)
            .then(|| SubIssueProgress { total: sub_total, completed: r.get(44).unwrap_or(0) }),
        plan: match r.get::<_, Option<i64>>(45)? {
            Some(_) => Some(PlanInfo {
                day: r.get(46)?,
                hide: r.get(47)?,
                rank: r.get(48)?,
                remind_at: r.get(49)?,
                has_note: r.get(50)?,
            }),
            None => None,
        },
    })
}

pub fn hydrate_relations(c: &Connection, items: &mut [ItemSummary]) -> StoreResult<()> {
    if items.is_empty() {
        return Ok(());
    }
    let ids: Vec<i64> = items.iter().map(|i| i.id).collect();
    let arr = id_array(&ids);
    let mut labels: HashMap<i64, Vec<Label>> = HashMap::new();
    {
        let mut stmt = c.prepare(
            "SELECT il.item_id, l.name, l.color, l.description FROM item_labels il
             JOIN labels l ON l.id = il.label_id WHERE il.item_id IN rarray(?1) ORDER BY lower(l.name)",
        )?;
        let rows = stmt.query_map([arr.clone()], |r| {
            Ok((r.get::<_, i64>(0)?, Label { name: r.get(1)?, color: r.get(2)?, description: r.get(3)? }))
        })?;
        for row in rows {
            let (id, l) = row?;
            labels.entry(id).or_default().push(l);
        }
    }
    let mut assignees: HashMap<i64, Vec<Actor>> = HashMap::new();
    {
        let mut stmt = c.prepare(
            "SELECT a.item_id, a.login, COALESCE(u.avatar_url, '') FROM item_assignees a
             JOIN items i ON i.id = a.item_id
             LEFT JOIN users u ON u.host = i.host AND u.login = a.login
             WHERE a.item_id IN rarray(?1) ORDER BY lower(a.login)",
        )?;
        let rows = stmt.query_map([arr], |r| {
            Ok((r.get::<_, i64>(0)?, Actor { login: r.get(1)?, avatar_url: r.get(2)? }))
        })?;
        for row in rows {
            let (id, a) = row?;
            assignees.entry(id).or_default().push(a);
        }
    }
    for item in items.iter_mut() {
        item.labels = labels.remove(&item.id).unwrap_or_default();
        item.assignees = assignees.remove(&item.id).unwrap_or_default();
    }
    Ok(())
}

pub fn summaries_by_ids(c: &Connection, ids: &[ItemId]) -> StoreResult<Vec<ItemSummary>> {
    let mut stmt =
        c.prepare(&format!("SELECT {SUMMARY_COLS} FROM {SUMMARY_FROM} WHERE i.id IN rarray(?1)"))?;
    let mut items = stmt.query_map([id_array(ids)], row_summary)?.collect::<Result<Vec<_>, _>>()?;
    hydrate_relations(c, &mut items)?;
    let order: HashMap<i64, usize> = ids.iter().enumerate().map(|(i, id)| (*id, i)).collect();
    items.sort_by_key(|i| order.get(&i.id).copied().unwrap_or(usize::MAX));
    Ok(items)
}

pub fn list_items(
    c: &Connection,
    ctx: &QueryCtx,
    env: &Env,
    offset: i64,
    limit: i64,
) -> StoreResult<ItemPage> {
    let compiled = compile(ctx, env);
    let where_sql = compiled.sql.where_sql();
    let total: i64 = c.query_row(
        &format!("SELECT COUNT(*) FROM {ITEM_FROM} WHERE {where_sql}"),
        params_from_iter(compiled.sql.params.iter()),
        |r| r.get(0),
    )?;
    let mut params = compiled.sql.params.clone();
    params.push(Value::from(limit.clamp(1, 500)));
    params.push(Value::from(offset.max(0)));
    let mut stmt = c.prepare(&format!(
        "SELECT {SUMMARY_COLS} FROM {SUMMARY_FROM} WHERE {where_sql} ORDER BY {} LIMIT ? OFFSET ?",
        compiled.order_by
    ))?;
    let mut items =
        stmt.query_map(params_from_iter(params.iter()), row_summary)?.collect::<Result<Vec<_>, _>>()?;
    hydrate_relations(c, &mut items)?;
    Ok(ItemPage { items, total })
}

pub fn matching_ids(
    c: &Connection,
    ctx: &QueryCtx,
    env: &Env,
    within: Option<&[ItemId]>,
    limit: i64,
) -> StoreResult<Vec<ItemId>> {
    let compiled = compile(ctx, env);
    let mut where_sql = compiled.sql.where_sql();
    let array = within.map(id_array);
    if array.is_some() {
        where_sql.push_str(" AND i.id IN rarray(?)");
    }
    let mut bound: Vec<&dyn rusqlite::ToSql> =
        compiled.sql.params.iter().map(|v| v as &dyn rusqlite::ToSql).collect();
    if let Some(a) = &array {
        bound.push(a);
    }
    bound.push(&limit);
    let mut stmt = c.prepare(&format!(
        "SELECT i.id FROM {ITEM_FROM} WHERE {where_sql} ORDER BY {} LIMIT ?",
        compiled.order_by
    ))?;
    let ids = stmt.query_map(params_from_iter(bound.iter()), |r| r.get(0))?.collect::<Result<Vec<_>, _>>()?;
    Ok(ids)
}

fn sum_case(where_sql: &str) -> String {
    format!("COALESCE(SUM(CASE WHEN ({where_sql}) THEN 1 ELSE 0 END), 0)")
}

pub fn counts(c: &Connection, ctx: &QueryCtx, chips: &[ChipSpec], env: &Env) -> StoreResult<Counts> {
    let mut selects: Vec<String> = Vec::new();
    let mut params: Vec<Value> = Vec::new();
    let mut push = |sql: Sql, selects: &mut Vec<String>| {
        selects.push(sum_case(&sql.where_sql()));
        params.extend(sql.params);
    };

    for lens in Lens::ALL {
        let c = compile_with(&QueryCtx::new(ctx.scope, lens, ""), env, None, true);
        push(c.sql, &mut selects);
    }
    for state in [StateFilter::Open, StateFilter::Closed, StateFilter::All] {
        let c = compile_with(ctx, env, Some(state), true);
        push(c.sql, &mut selects);
    }
    push(compile(ctx, env).sql, &mut selects);
    for chip in chips {
        let c = compile(&QueryCtx::new(ctx.scope, ctx.lens, chip.q.clone()), env);
        push(c.sql, &mut selects);
    }
    for scope in [Scope::Issues, Scope::Pulls, Scope::All] {
        let c = compile(&QueryCtx::new(scope, Lens::Inbox, ""), env);
        push(c.sql, &mut selects);
    }

    let sql = format!("SELECT {} FROM {ITEM_FROM} WHERE {VISIBLE}", selects.join(", "));
    let values: Vec<i64> = c.query_row(&sql, params_from_iter(params.iter()), |r| {
        (0..selects.len()).map(|i| r.get::<_, i64>(i)).collect::<rusqlite::Result<Vec<_>>>()
    })?;

    let mut it = values.into_iter();
    let mut next = || it.next().unwrap_or(0);
    let lenses = Lens::ALL.iter().map(|&lens| LensCount { lens, count: next() }).collect();
    let states = StateCounts { open: next(), closed: next(), all: next() };
    let total = next();
    let chips = chips.iter().map(|c| ChipCount { key: c.key.clone(), count: next() }).collect();
    let unread = ScopeCounts { issues: next(), pulls: next() };
    let session = next();
    Ok(Counts { total, lenses, states, chips, unread, session })
}

pub fn facets(c: &Connection, scope: Scope) -> StoreResult<Facets> {
    let scope_sql = match scope {
        Scope::Issues => " AND i.kind = 'issue'",
        Scope::Pulls => " AND i.kind = 'pr'",
        Scope::All => "",
    };
    let base = format!("FROM {ITEM_FROM} WHERE {VISIBLE} AND i.state = 'open'{scope_sql}");
    let facet = |sql: &str| -> StoreResult<Vec<Facet>> {
        let mut stmt = c.prepare(sql)?;
        let rows = stmt
            .query_map([], |r| Ok(Facet { value: r.get(0)?, color: r.get(1)?, count: r.get(2)? }))?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    };
    Ok(Facets {
        labels: facet(&format!(
            "SELECT l.name, MIN(l.color), COUNT(*) FROM item_labels il JOIN labels l ON l.id = il.label_id
             JOIN items i ON i.id = il.item_id JOIN repos r ON r.id = i.repo_id LEFT JOIN pr_meta p ON p.item_id = i.id
             WHERE {VISIBLE} AND i.state = 'open'{scope_sql}
             GROUP BY lower(l.name) ORDER BY COUNT(*) DESC LIMIT 300"
        ))?,
        authors: facet(&format!(
            "SELECT i.author_login, NULL, COUNT(*) {base} AND i.author_login IS NOT NULL
             GROUP BY lower(i.author_login) ORDER BY COUNT(*) DESC LIMIT 200"
        ))?,
        assignees: facet(&format!(
            "SELECT a.login, NULL, COUNT(*) FROM item_assignees a JOIN items i ON i.id = a.item_id
             JOIN repos r ON r.id = i.repo_id LEFT JOIN pr_meta p ON p.item_id = i.id
             WHERE {VISIBLE} AND i.state = 'open'{scope_sql}
             GROUP BY lower(a.login) ORDER BY COUNT(*) DESC LIMIT 200"
        ))?,
        owners: facet(&format!(
            "SELECT r.owner, NULL, COUNT(*) {base} GROUP BY lower(r.owner) ORDER BY COUNT(*) DESC LIMIT 200"
        ))?,
        repos: facet(&format!(
            "SELECT r.owner || '/' || r.name, NULL, COUNT(*) {base} GROUP BY r.id ORDER BY COUNT(*) DESC LIMIT 400"
        ))?,
        milestones: facet(&format!(
            "SELECT m.title, NULL, COUNT(*) FROM items i JOIN repos r ON r.id = i.repo_id
             LEFT JOIN pr_meta p ON p.item_id = i.id JOIN milestones m ON m.id = i.milestone_id
             WHERE {VISIBLE} AND i.state = 'open'{scope_sql}
             GROUP BY lower(m.title) ORDER BY COUNT(*) DESC LIMIT 200"
        ))?,
    })
}

impl Store {
    fn env(&self) -> Env {
        Env::from_settings(&self.settings(), crate::now_ms())
    }

    pub async fn list(&self, ctx: QueryCtx, offset: i64, limit: i64) -> StoreResult<ItemPage> {
        let env = self.env();
        self.read(move |c| list_items(c, &ctx, &env, offset, limit)).await
    }

    pub async fn summaries(&self, ids: Vec<ItemId>) -> StoreResult<Vec<ItemSummary>> {
        self.read(move |c| summaries_by_ids(c, &ids)).await
    }

    pub async fn counts(&self, ctx: QueryCtx, chips: Vec<ChipSpec>) -> StoreResult<Counts> {
        let env = self.env();
        self.read(move |c| counts(c, &ctx, &chips, &env)).await
    }

    pub async fn facets(&self, scope: Scope) -> StoreResult<Facets> {
        self.read(move |c| facets(c, scope)).await
    }

    pub async fn matching(
        &self,
        ctx: QueryCtx,
        within: Option<Vec<ItemId>>,
        limit: i64,
    ) -> StoreResult<Vec<ItemId>> {
        let env = self.env();
        self.read(move |c| matching_ids(c, &ctx, &env, within.as_deref(), limit)).await
    }

    pub async fn inbox_count(&self) -> StoreResult<i64> {
        let env = self.env();
        self.read(move |c| {
            let compiled = compile(&QueryCtx::new(Scope::All, Lens::Inbox, ""), &env);
            Ok(c.query_row(
                &format!("SELECT COUNT(*) FROM {ITEM_FROM} WHERE {}", compiled.sql.where_sql()),
                params_from_iter(compiled.sql.params.iter()),
                |r| r.get(0),
            )?)
        })
        .await
    }
}
