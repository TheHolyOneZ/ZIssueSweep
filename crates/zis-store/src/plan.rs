use std::{cmp::Ordering, collections::HashMap};

use rusqlite::{Connection, OptionalExtension, params, params_from_iter};
use serde::{Deserialize, Serialize};
use zis_model::{
    GroupBy, GroupRule, ItemId, ItemRule, ItemState, ItemSummary, Label, Lens, PlanEntry, QueryCtx, Queue,
    QueueGroup, Recipe, RepoId, Scope, Who,
};

use crate::{
    Domain, Env, SUMMARY_COLS, SUMMARY_FROM, Store, StoreError, StoreResult, TriageRow, WriteCtx, compile,
    day_at_ms, hydrate_relations, involves, is_day_str, iso_weekday, row_summary, snapshot_triage,
};

pub(crate) type PlanUndo = (Vec<(ItemId, Option<PlanSnap>)>, Vec<TriageRow>);

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct PlanSnap {
    pub day: Option<String>,
    pub hide: bool,
    pub rank: Option<f64>,
    pub remind_at: Option<i64>,
    pub reminded: bool,
    pub note: String,
}

impl PlanSnap {
    fn is_empty(&self) -> bool {
        self.day.is_none() && self.rank.is_none() && self.remind_at.is_none() && self.note.is_empty()
    }
}

fn load(tx: &Connection, id: ItemId) -> StoreResult<Option<PlanSnap>> {
    Ok(tx
        .query_row(
            "SELECT day, hide, rank, remind_at, reminded, note FROM plans WHERE item_id=?1",
            [id],
            |r| {
                Ok(PlanSnap {
                    day: r.get(0)?,
                    hide: r.get(1)?,
                    rank: r.get(2)?,
                    remind_at: r.get(3)?,
                    reminded: r.get(4)?,
                    note: r.get(5)?,
                })
            },
        )
        .optional()?)
}

fn write(tx: &Connection, id: ItemId, snap: &PlanSnap, now: i64) -> StoreResult<()> {
    if snap.is_empty() {
        tx.execute("DELETE FROM plans WHERE item_id=?1", [id])?;
    } else {
        tx.execute(
            "INSERT INTO plans(item_id, day, hide, rank, remind_at, reminded, note, updated_at)
             VALUES(?1,?2,?3,?4,?5,?6,?7,?8)
             ON CONFLICT(item_id) DO UPDATE SET day=excluded.day, hide=excluded.hide, rank=excluded.rank,
               remind_at=excluded.remind_at, reminded=excluded.reminded, note=excluded.note,
               updated_at=excluded.updated_at",
            params![id, snap.day, snap.hide, snap.rank, snap.remind_at, snap.reminded, snap.note, now],
        )?;
    }
    Ok(())
}

pub(crate) fn snapshot_plans(
    ctx: &WriteCtx<'_>,
    ids: &[ItemId],
) -> StoreResult<Vec<(ItemId, Option<PlanSnap>)>> {
    ids.iter().map(|id| Ok((*id, load(&ctx.tx, *id)?))).collect()
}

pub(crate) fn restore_plans(
    ctx: &mut WriteCtx<'_>,
    rows: &[(ItemId, Option<PlanSnap>)],
    triage: &[TriageRow],
) -> StoreResult<()> {
    for (id, snap) in rows {
        write(&ctx.tx, *id, &snap.clone().unwrap_or_default(), ctx.now)?;
        ctx.touch_detail(*id);
    }
    for row in triage {
        ctx.tx
            .execute("UPDATE items SET snoozed_until=?2 WHERE id=?1", params![row.id, row.snoozed_until])?;
    }
    let ids: Vec<ItemId> = rows.iter().map(|r| r.0).collect();
    ctx.touch_many(&ids);
    Ok(())
}

fn check_day(day: &str) -> StoreResult<()> {
    if is_day_str(day) {
        Ok(())
    } else {
        Err(StoreError::Invalid(format!("{day} isn't a day like 2026-12-24")))
    }
}

fn set_day(ctx: &mut WriteCtx<'_>, id: ItemId, day: Option<&str>, hide: bool) -> StoreResult<()> {
    let mut snap = load(&ctx.tx, id)?.unwrap_or_default();
    let was_hidden = snap.hide;
    snap.day = day.map(str::to_string);
    snap.hide = hide && day.is_some();
    if snap.day.is_some() && snap.remind_at.is_some() {
        snap.reminded = false;
    }
    write(&ctx.tx, id, &snap, ctx.now)?;
    match (snap.hide, day) {
        (true, Some(d)) => {
            let until = day_at_ms(d, 0).unwrap_or(ctx.now);
            ctx.tx.execute("UPDATE items SET snoozed_until=?2 WHERE id=?1", params![id, until])?;
        }
        _ if was_hidden => {
            ctx.tx.execute("UPDATE items SET snoozed_until=NULL WHERE id=?1", [id])?;
        }
        _ => {}
    }
    ctx.touch(id);
    Ok(())
}

pub(crate) enum PlanAction<'a> {
    Day { ids: &'a [ItemId], day: Option<&'a str>, hide: bool },
    Days { entries: &'a [PlanEntry] },
    Remind { ids: &'a [ItemId], at: Option<i64> },
    Rank { ids: &'a [ItemId] },
}

pub(crate) fn apply_plan(ctx: &mut WriteCtx<'_>, action: PlanAction<'_>) -> StoreResult<PlanUndo> {
    let ids: Vec<ItemId> = match &action {
        PlanAction::Day { ids, .. } | PlanAction::Remind { ids, .. } | PlanAction::Rank { ids } => {
            ids.to_vec()
        }
        PlanAction::Days { entries } => entries.iter().map(|e| e.item_id).collect(),
    };
    let rows = snapshot_plans(ctx, &ids)?;
    let triage = snapshot_triage(ctx, &ids)?;
    match action {
        PlanAction::Day { ids, day, hide } => {
            if let Some(d) = day {
                check_day(d)?;
            }
            for id in ids {
                set_day(ctx, *id, day, hide)?;
            }
        }
        PlanAction::Days { entries } => {
            for e in entries {
                check_day(&e.day)?;
                set_day(ctx, e.item_id, Some(&e.day), false)?;
            }
        }
        PlanAction::Remind { ids, at } => {
            for id in ids {
                let mut snap = load(&ctx.tx, *id)?.unwrap_or_default();
                snap.remind_at = at;
                snap.reminded = false;
                write(&ctx.tx, *id, &snap, ctx.now)?;
                ctx.touch(*id);
            }
        }
        PlanAction::Rank { ids } => {
            for (i, id) in ids.iter().enumerate() {
                let mut snap = load(&ctx.tx, *id)?.unwrap_or_default();
                snap.rank = Some((i + 1) as f64);
                write(&ctx.tx, *id, &snap, ctx.now)?;
                ctx.touch(*id);
            }
        }
    }
    Ok((rows, triage))
}

pub fn label_priority(labels: &[Label]) -> u8 {
    let mut best = 5u8;
    for l in labels {
        let n = l.name.to_ascii_lowercase();
        let n = n.trim_start_matches("priority").trim_start_matches([':', '/', '-', ' ']).trim();
        let p = match n {
            "p0" | "critical" | "urgent" | "blocker" | "highest" | "sev0" | "sev1" => 0,
            "p1" | "high" | "important" | "sev2" => 1,
            "p2" | "medium" | "normal" | "sev3" => 2,
            "p3" | "low" | "minor" => 3,
            "p4" | "lowest" | "trivial" => 4,
            _ => 5,
        };
        best = best.min(p);
    }
    best
}

fn item_cmp(rules: &[ItemRule], a: &ItemSummary, b: &ItemSummary) -> Ordering {
    for rule in rules {
        let o = match rule {
            ItemRule::Manual => {
                let ra = a.plan.as_ref().and_then(|p| p.rank);
                let rb = b.plan.as_ref().and_then(|p| p.rank);
                match (ra, rb) {
                    (Some(x), Some(y)) => x.partial_cmp(&y).unwrap_or(Ordering::Equal),
                    (Some(_), None) => Ordering::Less,
                    (None, Some(_)) => Ordering::Greater,
                    (None, None) => Ordering::Equal,
                }
            }
            ItemRule::Planned => {
                let da = a.plan.as_ref().and_then(|p| p.day.clone());
                let db = b.plan.as_ref().and_then(|p| p.day.clone());
                match (da, db) {
                    (Some(x), Some(y)) => x.cmp(&y),
                    (Some(_), None) => Ordering::Less,
                    (None, Some(_)) => Ordering::Greater,
                    (None, None) => Ordering::Equal,
                }
            }
            ItemRule::Priority => label_priority(&a.labels).cmp(&label_priority(&b.labels)),
            ItemRule::Oldest => a.created_at.cmp(&b.created_at),
            ItemRule::Newest => b.created_at.cmp(&a.created_at),
            ItemRule::MostReactions => b.reaction_count.cmp(&a.reaction_count),
            ItemRule::MostComments => b.comment_count.cmp(&a.comment_count),
            ItemRule::RecentActivity => b.last_activity_at.cmp(&a.last_activity_at),
            ItemRule::LeastActivity => a.last_activity_at.cmp(&b.last_activity_at),
        };
        if o != Ordering::Equal {
            return o;
        }
    }
    a.created_at.cmp(&b.created_at).then(a.id.cmp(&b.id))
}

struct Group {
    key: String,
    title: String,
    repo_id: Option<RepoId>,
    hue: Option<i32>,
    pinned: bool,
    items: Vec<ItemSummary>,
}

impl Group {
    fn count(&self) -> i64 {
        self.items.len() as i64
    }
    fn oldest(&self) -> i64 {
        self.items.iter().map(|i| i.created_at).min().unwrap_or(i64::MAX)
    }
    fn recent(&self) -> i64 {
        self.items.iter().map(|i| i.last_activity_at).max().unwrap_or(0)
    }
    fn planned(&self) -> i64 {
        self.items.iter().filter(|i| i.plan.as_ref().is_some_and(|p| p.day.is_some())).count() as i64
    }
}

fn group_cmp(rules: &[GroupRule], a: &Group, b: &Group) -> Ordering {
    for rule in rules {
        let o = match rule {
            GroupRule::MostOpen => b.count().cmp(&a.count()),
            GroupRule::FewestOpen => a.count().cmp(&b.count()),
            GroupRule::OldestIssue => a.oldest().cmp(&b.oldest()),
            GroupRule::RecentActivity => b.recent().cmp(&a.recent()),
            GroupRule::PinnedFirst => b.pinned.cmp(&a.pinned),
            GroupRule::MostPlanned => b.planned().cmp(&a.planned()),
            GroupRule::Name => a.title.to_lowercase().cmp(&b.title.to_lowercase()),
        };
        if o != Ordering::Equal {
            return o;
        }
    }
    a.title.to_lowercase().cmp(&b.title.to_lowercase())
}

pub fn order_queue(recipe: &Recipe, items: Vec<ItemSummary>, pinned: &[RepoId]) -> Queue {
    let total = items.len() as i64;
    let mut groups: Vec<Group> = Vec::new();
    let mut index: HashMap<String, usize> = HashMap::new();
    for item in items {
        let (key, title, repo_id, hue) = match recipe.group {
            GroupBy::Repo => (
                format!("repo:{}", item.repo_id),
                item.repo_full_name.clone(),
                Some(item.repo_id),
                Some(item.repo_hue),
            ),
            GroupBy::Owner => {
                let owner = item.repo_full_name.split('/').next().unwrap_or_default().to_string();
                (format!("owner:{}", owner.to_lowercase()), owner, None, None)
            }
            GroupBy::Milestone => match &item.milestone {
                Some(m) => (format!("milestone:{}", m.title.to_lowercase()), m.title.clone(), None, None),
                None => ("milestone:".into(), "No milestone".into(), None, None),
            },
            GroupBy::Assignee => match item.assignees.first() {
                Some(a) => (format!("assignee:{}", a.login.to_lowercase()), a.login.clone(), None, None),
                None => ("assignee:".into(), "Unassigned".into(), None, None),
            },
            GroupBy::None => ("all".into(), "Everything".into(), None, None),
        };
        let at = *index.entry(key.clone()).or_insert_with(|| {
            groups.push(Group {
                key,
                title,
                repo_id,
                hue,
                pinned: repo_id.is_some_and(|r| pinned.contains(&r)),
                items: Vec::new(),
            });
            groups.len() - 1
        });
        groups[at].items.push(item);
    }
    for g in &mut groups {
        g.items.sort_by(|a, b| item_cmp(&recipe.item_order, a, b));
    }
    groups.sort_by(|a, b| group_cmp(&recipe.group_order, a, b));
    Queue {
        total,
        groups: groups
            .into_iter()
            .map(|g| QueueGroup {
                count: g.count(),
                oldest_at: g.items.iter().map(|i| i.created_at).min(),
                planned: g.planned(),
                key: g.key,
                title: g.title,
                repo_id: g.repo_id,
                hue: g.hue,
                items: g.items,
            })
            .collect(),
    }
}

pub fn distribute(
    order: &[ItemId],
    load: &HashMap<String, i64>,
    today: &str,
    limit: i64,
    workdays: &[i64],
    horizon_days: i64,
) -> Vec<PlanEntry> {
    let mut out = Vec::new();
    let mut next = order.iter();
    'days: for offset in 0..horizon_days.max(1) {
        let day = crate::add_days(today, offset);
        if !iso_weekday(&day).is_some_and(|w| workdays.contains(&w)) {
            continue;
        }
        let free = limit - load.get(&day).copied().unwrap_or(0);
        for _ in 0..free.max(0) {
            match next.next() {
                Some(id) => out.push(PlanEntry { item_id: *id, day: day.clone() }),
                None => break 'days,
            }
        }
    }
    out
}

fn default_recipes() -> Vec<Recipe> {
    let base = |name: &str, group, group_order: Vec<GroupRule>, item_order: Vec<ItemRule>| Recipe {
        id: 0,
        name: name.into(),
        group,
        group_order,
        item_order,
        scope: Scope::Issues,
        who: Who::Anyone,
        q: String::new(),
    };
    vec![
        base(
            "Biggest repo first",
            GroupBy::Repo,
            vec![GroupRule::PinnedFirst, GroupRule::MostOpen, GroupRule::OldestIssue],
            vec![ItemRule::Manual, ItemRule::Priority, ItemRule::Oldest],
        ),
        base(
            "Oldest repo first",
            GroupBy::Repo,
            vec![GroupRule::OldestIssue],
            vec![ItemRule::Manual, ItemRule::Oldest],
        ),
        base("Longest waiting", GroupBy::None, vec![], vec![ItemRule::Manual, ItemRule::Oldest]),
        base(
            "Most wanted",
            GroupBy::None,
            vec![],
            vec![ItemRule::Manual, ItemRule::Priority, ItemRule::MostReactions, ItemRule::MostComments],
        ),
    ]
}

fn read_recipes(c: &Connection) -> StoreResult<Vec<Recipe>> {
    let mut stmt = c.prepare("SELECT id, spec FROM plan_recipes ORDER BY position, id")?;
    let rows = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;
    let mut out = Vec::new();
    for row in rows {
        let (id, spec) = row?;
        if let Ok(mut recipe) = serde_json::from_str::<Recipe>(&spec) {
            recipe.id = id;
            out.push(recipe);
        }
    }
    Ok(out)
}

fn queue_items(c: &Connection, recipe: &Recipe, env: &Env) -> StoreResult<Vec<ItemSummary>> {
    let ctx = QueryCtx { scope: recipe.scope, lens: Lens::Open, q: recipe.q.clone() };
    let compiled = compile(&ctx, env);
    let mut sql = compiled.sql;
    sql.clauses.push("(i.snoozed_until IS NULL OR i.snoozed_until <= ?)".into());
    sql.params.push(env.now.into());
    let assigned = format!("(i.involves & {}) != 0", involves::ASSIGNED);
    let unassigned = "NOT EXISTS (SELECT 1 FROM item_assignees a WHERE a.item_id = i.id)";
    match recipe.who {
        Who::Anyone => {}
        Who::Me => sql.clauses.push(assigned),
        Who::Unassigned => sql.clauses.push(unassigned.into()),
        Who::MeOrUnassigned => sql.clauses.push(format!("({assigned} OR {unassigned})")),
    }
    let mut stmt = c.prepare(&format!(
        "SELECT {SUMMARY_COLS} FROM {SUMMARY_FROM} WHERE {} LIMIT 5000",
        sql.where_sql()
    ))?;
    let mut items =
        stmt.query_map(params_from_iter(sql.params.iter()), row_summary)?.collect::<Result<Vec<_>, _>>()?;
    hydrate_relations(c, &mut items)?;
    Ok(items)
}

fn pinned_repos(c: &Connection) -> StoreResult<Vec<RepoId>> {
    let mut stmt = c.prepare("SELECT id FROM repos WHERE pinned = 1")?;
    Ok(stmt.query_map([], |r| r.get(0))?.collect::<Result<Vec<_>, _>>()?)
}

fn day_load(c: &Connection, from: &str) -> StoreResult<HashMap<String, i64>> {
    let mut stmt = c.prepare(
        "SELECT pl.day, COUNT(*) FROM plans pl JOIN items i ON i.id = pl.item_id
         WHERE pl.day >= ?1 AND i.state = 'open' AND i.deleted_at IS NULL GROUP BY pl.day",
    )?;
    let rows = stmt.query_map([from], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))?;
    Ok(rows.collect::<Result<HashMap<_, _>, _>>()?)
}

#[derive(Debug, Clone)]
pub struct Reminder {
    pub item_id: ItemId,
    pub title: String,
    pub reference: String,
}

impl Store {
    pub async fn queue(&self, recipe: Recipe) -> StoreResult<Queue> {
        let env = Env::from_settings(&self.settings(), crate::now_ms());
        self.read(move |c| {
            let items = queue_items(c, &recipe, &env)?;
            let pinned = pinned_repos(c)?;
            Ok(order_queue(&recipe, items, &pinned))
        })
        .await
    }

    pub async fn planned_between(&self, from: String, to: String) -> StoreResult<Vec<ItemSummary>> {
        if !is_day_str(&from) || !is_day_str(&to) {
            return Err(StoreError::Invalid("Days look like 2026-12-24".into()));
        }
        self.read(move |c| {
            let mut stmt = c.prepare(&format!(
                "SELECT {SUMMARY_COLS} FROM {SUMMARY_FROM}
                 WHERE {} AND pl.day BETWEEN ?1 AND ?2 ORDER BY pl.day, pl.rank IS NULL, pl.rank, i.created_at",
                crate::VISIBLE
            ))?;
            let mut items = stmt.query_map(params![from, to], row_summary)?.collect::<Result<Vec<_>, _>>()?;
            hydrate_relations(c, &mut items)?;
            Ok(items)
        })
        .await
    }

    pub async fn auto_plan(&self, recipe: Recipe, horizon_days: i64) -> StoreResult<Vec<PlanEntry>> {
        let settings = self.settings();
        let env = Env::from_settings(&settings, crate::now_ms());
        self.read(move |c| {
            let items = queue_items(c, &recipe, &env)?;
            let pinned = pinned_repos(c)?;
            let queue = order_queue(&recipe, items, &pinned);
            let order: Vec<ItemId> = queue
                .groups
                .iter()
                .flat_map(|g| g.items.iter())
                .filter(|i| i.state == ItemState::Open && i.plan.as_ref().is_none_or(|p| p.day.is_none()))
                .map(|i| i.id)
                .collect();
            let load = day_load(c, &env.today)?;
            Ok(distribute(
                &order,
                &load,
                &env.today,
                settings.plan_daily_limit,
                &settings.plan_workdays,
                horizon_days.clamp(1, 90),
            ))
        })
        .await
    }

    pub async fn recipes(&self) -> StoreResult<Vec<Recipe>> {
        let existing = self.read(read_recipes).await?;
        if !existing.is_empty() {
            return Ok(existing);
        }
        self.write(zis_model::ChangeReason::Local, |ctx| {
            for (i, r) in default_recipes().into_iter().enumerate() {
                ctx.tx.execute(
                    "INSERT INTO plan_recipes(name, spec, position, created_at) VALUES(?1,?2,?3,?4)",
                    params![r.name, serde_json::to_string(&r)?, i as i64, ctx.now],
                )?;
            }
            Ok(())
        })
        .await?;
        self.read(read_recipes).await
    }

    pub async fn save_recipe(&self, recipe: Recipe) -> StoreResult<Recipe> {
        let name = recipe.name.trim().to_string();
        if name.is_empty() {
            return Err(StoreError::Invalid("Give the order a name".into()));
        }
        let mut recipe = Recipe { name, ..recipe };
        let saved = self
            .write(zis_model::ChangeReason::Local, move |ctx| {
                let spec = serde_json::to_string(&recipe)?;
                if recipe.id == 0 {
                    let position: i64 =
                        ctx.tx.query_row("SELECT COALESCE(MAX(position), 0) + 1 FROM plan_recipes", [], |r| r.get(0))?;
                    recipe.id = ctx.tx.query_row(
                        "INSERT INTO plan_recipes(name, spec, position, created_at) VALUES(?1,?2,?3,?4) RETURNING id",
                        params![recipe.name, spec, position, ctx.now],
                        |r| r.get(0),
                    )?;
                } else {
                    let n = ctx.tx.execute(
                        "UPDATE plan_recipes SET name=?2, spec=?3 WHERE id=?1",
                        params![recipe.id, recipe.name, spec],
                    )?;
                    if n == 0 {
                        return Err(StoreError::Invalid("That order no longer exists".into()));
                    }
                }
                ctx.dirty(Domain::Settings);
                Ok(recipe)
            })
            .await?;
        Ok(saved)
    }

    pub async fn delete_recipe(&self, id: i64) -> StoreResult<()> {
        self.write(zis_model::ChangeReason::Local, move |ctx| {
            ctx.tx.execute("DELETE FROM plan_recipes WHERE id=?1", [id])?;
            ctx.dirty(Domain::Settings);
            Ok(())
        })
        .await
    }

    pub async fn set_note(&self, item_id: ItemId, body: String) -> StoreResult<()> {
        self.write(zis_model::ChangeReason::Op, move |ctx| {
            let mut snap = load(&ctx.tx, item_id)?.unwrap_or_default();
            snap.note = body.trim_end().to_string();
            write(&ctx.tx, item_id, &snap, ctx.now)?;
            crate::refresh_fts(ctx, item_id)?;
            ctx.touch(item_id);
            ctx.touch_detail(item_id);
            Ok(())
        })
        .await
    }

    pub async fn take_due_reminders(&self, now: i64) -> StoreResult<Vec<Reminder>> {
        self.write(zis_model::ChangeReason::Op, move |ctx| {
            let due: Vec<Reminder> = {
                let mut stmt = ctx.tx.prepare(
                    "SELECT i.id, i.title, r.owner || '/' || r.name || '#' || i.number
                     FROM plans pl JOIN items i ON i.id = pl.item_id JOIN repos r ON r.id = i.repo_id
                     WHERE pl.remind_at IS NOT NULL AND pl.reminded = 0 AND pl.remind_at <= ?1
                       AND i.deleted_at IS NULL",
                )?;
                stmt.query_map([now], |r| {
                    Ok(Reminder { item_id: r.get(0)?, title: r.get(1)?, reference: r.get(2)? })
                })?
                .collect::<Result<Vec<_>, _>>()?
            };
            for r in &due {
                ctx.tx.execute("UPDATE plans SET reminded=1 WHERE item_id=?1", [r.item_id])?;
                ctx.touch(r.item_id);
            }
            Ok(due)
        })
        .await
    }

    pub async fn planned_today(&self) -> StoreResult<Vec<ItemSummary>> {
        let today = crate::local_day(crate::now_ms());
        self.read(move |c| {
            let mut stmt = c.prepare(&format!(
                "SELECT {SUMMARY_COLS} FROM {SUMMARY_FROM}
                 WHERE {} AND i.state = 'open' AND pl.day IS NOT NULL AND pl.day <= ?1
                 ORDER BY pl.day, pl.rank IS NULL, pl.rank",
                crate::VISIBLE
            ))?;
            Ok(stmt.query_map([today], row_summary)?.collect::<Result<Vec<_>, _>>()?)
        })
        .await
    }
}
