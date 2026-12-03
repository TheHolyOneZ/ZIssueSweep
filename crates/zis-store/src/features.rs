use rusqlite::{Connection, OptionalExtension, params, params_from_iter};
use zis_model::{
    Board, BoardColumn, BoardData, BoardGroup, ChangeReason, ItemId, ItemState, Lens, QueryCtx, Rule,
    RuleAction, RuleDryRun, RuleTrigger, SavedView, Scope, Snippet,
};

use crate::{
    Domain, Env, ITEM_FROM, SUMMARY_COLS, SUMMARY_FROM, Store, StoreError, StoreResult, compile,
    hydrate_relations, row_summary,
};

fn scope_str(s: Scope) -> &'static str {
    match s {
        Scope::Issues => "issues",
        Scope::Pulls => "pulls",
        Scope::All => "all",
    }
}

fn parse_scope(s: &str) -> Scope {
    match s {
        "issues" => Scope::Issues,
        "pulls" => Scope::Pulls,
        _ => Scope::All,
    }
}

fn next_position(c: &Connection, table: &str) -> StoreResult<i64> {
    Ok(c.query_row(&format!("SELECT COALESCE(MAX(position)+1, 0) FROM {table}"), [], |r| r.get(0))?)
}

pub fn list_rules(c: &Connection) -> StoreResult<Vec<Rule>> {
    let mut stmt = c.prepare(
        "SELECT id, name, enabled, scope, query, trigger, actions, fire_count, last_fired_at, position
         FROM rules ORDER BY position",
    )?;
    let rows = stmt
        .query_map([], |r| {
            Ok(Rule {
                id: r.get(0)?,
                name: r.get(1)?,
                enabled: r.get(2)?,
                scope: parse_scope(&r.get::<_, String>(3)?),
                query: r.get(4)?,
                trigger: if r.get::<_, String>(5)? == "anyUpdate" {
                    RuleTrigger::AnyUpdate
                } else {
                    RuleTrigger::NewItem
                },
                actions: serde_json::from_str(&r.get::<_, String>(6)?).unwrap_or_default(),
                fire_count: r.get(7)?,
                last_fired_at: r.get(8)?,
                position: r.get(9)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

impl Store {
    pub async fn views(&self) -> StoreResult<Vec<SavedView>> {
        self.read(|c| {
            let mut stmt =
                c.prepare("SELECT id, name, query, icon, scope, position FROM views ORDER BY position")?;
            let rows = stmt
                .query_map([], |r| {
                    Ok(SavedView {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        query: r.get(2)?,
                        icon: r.get(3)?,
                        scope: parse_scope(&r.get::<_, String>(4)?),
                        position: r.get(5)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
        .await
    }

    pub async fn save_view(&self, mut view: SavedView) -> StoreResult<SavedView> {
        if view.name.trim().is_empty() {
            return Err(StoreError::Invalid("A view needs a name".into()));
        }
        self.write(ChangeReason::Local, move |ctx| {
            if view.id.is_empty() {
                view.id = uuid::Uuid::new_v4().to_string();
                view.position = next_position(&ctx.tx, "views")?;
            }
            ctx.tx.execute(
                "INSERT INTO views(id, name, query, icon, scope, position) VALUES(?1,?2,?3,?4,?5,?6)
                 ON CONFLICT(id) DO UPDATE SET name=excluded.name, query=excluded.query, icon=excluded.icon,
                    scope=excluded.scope, position=excluded.position",
                params![
                    view.id,
                    view.name.trim(),
                    view.query,
                    view.icon,
                    scope_str(view.scope),
                    view.position
                ],
            )?;
            ctx.dirty(Domain::Views);
            Ok(view)
        })
        .await
    }

    pub async fn delete_view(&self, id: String) -> StoreResult<()> {
        self.write(ChangeReason::Local, move |ctx| {
            ctx.tx.execute("DELETE FROM views WHERE id=?1", [id])?;
            ctx.dirty(Domain::Views);
            Ok(())
        })
        .await
    }

    pub async fn snippets(&self) -> StoreResult<Vec<Snippet>> {
        self.read(|c| {
            let mut stmt = c.prepare(
                "SELECT id, name, body, shortcut, position, updated_at FROM snippets ORDER BY position",
            )?;
            let rows = stmt
                .query_map([], |r| {
                    Ok(Snippet {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        body: r.get(2)?,
                        shortcut: r.get(3)?,
                        position: r.get(4)?,
                        updated_at: r.get(5)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
        .await
    }

    pub async fn save_snippet(&self, mut s: Snippet) -> StoreResult<Snippet> {
        if s.name.trim().is_empty() || s.body.trim().is_empty() {
            return Err(StoreError::Invalid("A saved reply needs a name and some text".into()));
        }
        self.write(ChangeReason::Local, move |ctx| {
            if s.id.is_empty() {
                s.id = uuid::Uuid::new_v4().to_string();
                s.position = next_position(&ctx.tx, "snippets")?;
            }
            s.updated_at = ctx.now;
            ctx.tx.execute(
                "INSERT INTO snippets(id, name, body, shortcut, position, updated_at) VALUES(?1,?2,?3,?4,?5,?6)
                 ON CONFLICT(id) DO UPDATE SET name=excluded.name, body=excluded.body, shortcut=excluded.shortcut,
                    position=excluded.position, updated_at=excluded.updated_at",
                params![s.id, s.name.trim(), s.body, s.shortcut, s.position, s.updated_at],
            )?;
            ctx.dirty(Domain::Snippets);
            Ok(s)
        })
        .await
    }

    pub async fn delete_snippet(&self, id: String) -> StoreResult<()> {
        self.write(ChangeReason::Local, move |ctx| {
            ctx.tx.execute("DELETE FROM snippets WHERE id=?1", [id])?;
            ctx.dirty(Domain::Snippets);
            Ok(())
        })
        .await
    }

    pub async fn rules(&self) -> StoreResult<Vec<Rule>> {
        self.read(list_rules).await
    }

    pub async fn save_rule(&self, mut rule: Rule) -> StoreResult<Rule> {
        if rule.name.trim().is_empty() {
            return Err(StoreError::Invalid("A rule needs a name".into()));
        }
        if rule.actions.is_empty() {
            return Err(StoreError::Invalid("Pick at least one thing the rule should do".into()));
        }
        let parsed = zis_query::parse(&rule.query);
        if let Some(err) = parsed.errors.first() {
            return Err(StoreError::Invalid(err.clone()));
        }
        self.write(ChangeReason::Local, move |ctx| {
            if rule.id.is_empty() {
                rule.id = uuid::Uuid::new_v4().to_string();
                rule.position = next_position(&ctx.tx, "rules")?;
            }
            ctx.tx.execute(
                "INSERT INTO rules(id, name, enabled, scope, query, trigger, actions, position)
                 VALUES(?1,?2,?3,?4,?5,?6,?7,?8)
                 ON CONFLICT(id) DO UPDATE SET name=excluded.name, enabled=excluded.enabled, scope=excluded.scope,
                    query=excluded.query, trigger=excluded.trigger, actions=excluded.actions, position=excluded.position",
                params![
                    rule.id,
                    rule.name.trim(),
                    rule.enabled,
                    scope_str(rule.scope),
                    rule.query,
                    if rule.trigger == RuleTrigger::AnyUpdate { "anyUpdate" } else { "newItem" },
                    serde_json::to_string(&rule.actions)?,
                    rule.position
                ],
            )?;
            ctx.dirty(Domain::Rules);
            Ok(rule)
        })
        .await
    }

    pub async fn delete_rule(&self, id: String) -> StoreResult<()> {
        self.write(ChangeReason::Local, move |ctx| {
            ctx.tx.execute("DELETE FROM rules WHERE id=?1", [id])?;
            ctx.dirty(Domain::Rules);
            Ok(())
        })
        .await
    }

    pub async fn rule_dry_run(&self, rule: Rule) -> StoreResult<RuleDryRun> {
        let env = Env::from_settings(&self.settings(), crate::now_ms());
        self.read(move |c| {
            let parsed = zis_query::parse(&rule.query);
            if let Some(err) = parsed.errors.first() {
                return Ok(RuleDryRun { count: 0, sample: Vec::new(), error: Some(err.clone()) });
            }
            let ctx = QueryCtx::new(rule.scope, Lens::All, rule.query.clone());
            let compiled = crate::compile_with(
                &ctx,
                &env,
                Some(parsed.query.state.unwrap_or(zis_model::StateFilter::Open)),
                false,
            );
            let where_sql = compiled.sql.where_sql();
            let count: i64 = c.query_row(
                &format!("SELECT COUNT(*) FROM {ITEM_FROM} WHERE {where_sql}"),
                params_from_iter(compiled.sql.params.iter()),
                |r| r.get(0),
            )?;
            let mut stmt = c.prepare(&format!(
                "SELECT {SUMMARY_COLS} FROM {SUMMARY_FROM} WHERE {where_sql} ORDER BY {} LIMIT 10",
                compiled.order_by
            ))?;
            let mut sample = stmt
                .query_map(params_from_iter(compiled.sql.params.iter()), row_summary)?
                .collect::<Result<Vec<_>, _>>()?;
            hydrate_relations(c, &mut sample)?;
            Ok(RuleDryRun { count, sample, error: None })
        })
        .await
    }

    pub async fn rule_matches(&self, rule: Rule, candidates: Vec<ItemId>) -> StoreResult<Vec<(ItemId, i64)>> {
        let env = Env::from_settings(&self.settings(), crate::now_ms());
        self.read(move |c| {
            let ctx = QueryCtx::new(rule.scope, Lens::All, rule.query.clone());
            let parsed = zis_query::parse(&rule.query);
            let compiled = crate::compile_with(
                &ctx,
                &env,
                Some(parsed.query.state.unwrap_or(zis_model::StateFilter::All)),
                false,
            );
            let ids = crate::id_array(&candidates);
            let mut bound: Vec<&dyn rusqlite::ToSql> =
                compiled.sql.params.iter().map(|v| v as &dyn rusqlite::ToSql).collect();
            bound.push(&ids);
            bound.push(&rule.id);
            let mut stmt = c.prepare(&format!(
                "SELECT i.id, i.updated_at FROM {ITEM_FROM} WHERE {} AND i.id IN rarray(?)
                 AND NOT EXISTS (SELECT 1 FROM rule_runs rr WHERE rr.rule_id = ? AND rr.item_id = i.id
                                 AND rr.item_version = i.updated_at)",
                compiled.sql.where_sql()
            ))?;
            let rows = stmt
                .query_map(params_from_iter(bound.iter()), |r| Ok((r.get(0)?, r.get(1)?)))?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
        .await
    }

    pub async fn record_rule_runs(
        &self,
        rule_id: String,
        runs: Vec<(ItemId, i64)>,
        actions: Vec<RuleAction>,
    ) -> StoreResult<()> {
        self.write(ChangeReason::Rule, move |ctx| {
            for (item, version) in &runs {
                ctx.tx.execute(
                    "INSERT OR IGNORE INTO rule_runs(rule_id, item_id, item_version, at) VALUES(?1,?2,?3,?4)",
                    params![rule_id, item, version, ctx.now],
                )?;
                let name: Option<String> =
                    ctx.tx.query_row("SELECT name FROM rules WHERE id=?1", [&rule_id], |r| r.get(0)).optional()?;
                ctx.tx.execute(
                    "INSERT INTO change_log(at, item_id, kind, actor, mentions_me, detail) VALUES(?1,?2,'ruleFired',NULL,0,?3)",
                    params![ctx.now, item, name],
                )?;
            }
            ctx.tx.execute(
                "UPDATE rules SET fire_count=fire_count+?2, last_fired_at=?3 WHERE id=?1",
                params![rule_id, runs.len() as i64, ctx.now],
            )?;
            if actions.iter().any(|a| matches!(a, RuleAction::MuteRepo)) {
                for (item, _) in &runs {
                    ctx.tx.execute("UPDATE repos SET muted=1 WHERE id=(SELECT repo_id FROM items WHERE id=?1)", [item])?;
                }
                ctx.dirty(Domain::Repos);
            }
            let ids: Vec<ItemId> = runs.iter().map(|r| r.0).collect();
            ctx.touch_many(&ids);
            ctx.dirty(Domain::Rules);
            Ok(())
        })
        .await
    }

    pub async fn boards(&self) -> StoreResult<Vec<Board>> {
        self.read(|c| {
            let mut stmt =
                c.prepare("SELECT id, name, scope, query, grouping, position FROM boards ORDER BY position")?;
            let rows = stmt
                .query_map([], |r| {
                    Ok(Board {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        scope: parse_scope(&r.get::<_, String>(2)?),
                        query: r.get(3)?,
                        group: serde_json::from_str(&r.get::<_, String>(4)?).unwrap_or(BoardGroup::State),
                        position: r.get(5)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
        .await
    }

    pub async fn save_board(&self, mut b: Board) -> StoreResult<Board> {
        if b.name.trim().is_empty() {
            return Err(StoreError::Invalid("A board needs a name".into()));
        }
        self.write(ChangeReason::Local, move |ctx| {
            if b.id.is_empty() {
                b.id = uuid::Uuid::new_v4().to_string();
                b.position = next_position(&ctx.tx, "boards")?;
            }
            ctx.tx.execute(
                "INSERT INTO boards(id, name, scope, query, grouping, position) VALUES(?1,?2,?3,?4,?5,?6)
                 ON CONFLICT(id) DO UPDATE SET name=excluded.name, scope=excluded.scope, query=excluded.query,
                    grouping=excluded.grouping, position=excluded.position",
                params![
                    b.id,
                    b.name.trim(),
                    scope_str(b.scope),
                    b.query,
                    serde_json::to_string(&b.group)?,
                    b.position
                ],
            )?;
            ctx.dirty(Domain::Boards);
            Ok(b)
        })
        .await
    }

    pub async fn delete_board(&self, id: String) -> StoreResult<()> {
        self.write(ChangeReason::Local, move |ctx| {
            ctx.tx.execute("DELETE FROM boards WHERE id=?1", [id])?;
            ctx.dirty(Domain::Boards);
            Ok(())
        })
        .await
    }

    pub async fn board_data(&self, board: Board, per_column: i64) -> StoreResult<BoardData> {
        let env = Env::from_settings(&self.settings(), crate::now_ms());
        self.read(move |c| {
            let ctx = QueryCtx::new(board.scope, Lens::All, board.query.clone());
            let compiled = compile(&ctx, &env);
            let where_sql = compiled.sql.where_sql();
            let mut stmt = c.prepare(&format!(
                "SELECT {SUMMARY_COLS} FROM {SUMMARY_FROM} WHERE {where_sql} ORDER BY {} LIMIT 2000",
                compiled.order_by
            ))?;
            let mut items = stmt
                .query_map(params_from_iter(compiled.sql.params.iter()), row_summary)?
                .collect::<Result<Vec<_>, _>>()?;
            hydrate_relations(c, &mut items)?;

            let mut columns: Vec<BoardColumn> = Vec::new();
            let mut push = |key: String, title: String, color: Option<String>| {
                columns.push(BoardColumn { key, title, color, total: 0, items: Vec::new() });
            };
            match &board.group {
                BoardGroup::State => {
                    push("open".into(), "Open".into(), None);
                    push("closed".into(), "Closed".into(), None);
                }
                BoardGroup::Labels { names } => {
                    push("".into(), "No matching label".into(), None);
                    for n in names {
                        let color = items
                            .iter()
                            .flat_map(|i| &i.labels)
                            .find(|l| l.name.eq_ignore_ascii_case(n))
                            .map(|l| l.color.clone());
                        push(n.to_lowercase(), n.clone(), color);
                    }
                }
                BoardGroup::Assignee => {
                    push("".into(), "Unassigned".into(), None);
                    let mut logins: Vec<String> =
                        items.iter().flat_map(|i| i.assignees.iter().map(|a| a.login.clone())).collect();
                    logins.sort_by_key(|l| l.to_lowercase());
                    logins.dedup_by(|a, b| a.eq_ignore_ascii_case(b));
                    for l in logins {
                        push(l.to_lowercase(), l, None);
                    }
                }
                BoardGroup::Milestone => {
                    push("".into(), "No milestone".into(), None);
                    let mut ms: Vec<(String, String)> = items
                        .iter()
                        .filter_map(|i| i.milestone.as_ref().map(|m| (m.id.clone(), m.title.clone())))
                        .collect();
                    ms.sort_by(|a, b| a.1.cmp(&b.1));
                    ms.dedup_by(|a, b| a.0 == b.0);
                    for (id, title) in ms {
                        push(id, title, None);
                    }
                }
            }
            for item in items {
                let key = match &board.group {
                    BoardGroup::State => {
                        if item.state == ItemState::Open {
                            "open".to_string()
                        } else {
                            "closed".to_string()
                        }
                    }
                    BoardGroup::Labels { names } => names
                        .iter()
                        .find(|n| item.labels.iter().any(|l| l.name.eq_ignore_ascii_case(n)))
                        .map(|n| n.to_lowercase())
                        .unwrap_or_default(),
                    BoardGroup::Assignee => {
                        item.assignees.first().map(|a| a.login.to_lowercase()).unwrap_or_default()
                    }
                    BoardGroup::Milestone => {
                        item.milestone.as_ref().map(|m| m.id.clone()).unwrap_or_default()
                    }
                };
                if let Some(col) = columns.iter_mut().find(|c| c.key == key) {
                    col.total += 1;
                    if (col.items.len() as i64) < per_column {
                        col.items.push(item);
                    }
                }
            }
            if matches!(board.group, BoardGroup::Labels { .. } | BoardGroup::Assignee | BoardGroup::Milestone)
                && columns.first().is_some_and(|c| c.total == 0)
            {
                columns.remove(0);
            }
            Ok(BoardData { board, columns })
        })
        .await
    }
}
