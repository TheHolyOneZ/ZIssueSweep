use rusqlite::params_from_iter;
use rusqlite::types::Value;
use zis_model::{ActivityEntry, ActivityFilter, ChangeKind, ItemKind, ItemRef, ItemState};

use crate::{Store, StoreResult, item_url};

impl Store {
    pub async fn activity(&self, filter: ActivityFilter) -> StoreResult<Vec<ActivityEntry>> {
        self.read(move |c| {
            let mut clauses = vec!["i.deleted_at IS NULL".to_string()];
            let mut params: Vec<Value> = Vec::new();
            if !filter.kinds.is_empty() {
                let marks: Vec<&str> = filter.kinds.iter().map(|_| "?").collect();
                clauses.push(format!("l.kind IN ({})", marks.join(",")));
                params.extend(filter.kinds.iter().map(|k| Value::from(k.as_str().to_string())));
            }
            if filter.mentions_only {
                clauses.push("l.mentions_me = 1".into());
            }
            if let Some(before) = filter.before_id {
                clauses.push("l.id < ?".into());
                params.push(Value::from(before));
            }
            params.push(Value::from(filter.limit.clamp(1, 500)));
            let sql = format!(
                "SELECT l.id, l.kind, l.at, l.actor, l.mentions_me, l.detail, i.id, i.kind, i.number, i.title, i.state,
                        r.host, r.owner || '/' || r.name
                 FROM change_log l JOIN items i ON i.id = l.item_id JOIN repos r ON r.id = i.repo_id
                 WHERE {} ORDER BY l.id DESC LIMIT ?",
                clauses.join(" AND ")
            );
            let mut stmt = c.prepare(&sql)?;
            let rows = stmt
                .query_map(params_from_iter(params.iter()), |r| {
                    let kind = ItemKind::parse(&r.get::<_, String>(7)?);
                    let host: String = r.get(11)?;
                    let full: String = r.get(12)?;
                    let number: i64 = r.get(8)?;
                    Ok(ActivityEntry {
                        id: r.get(0)?,
                        kind: ChangeKind::parse(&r.get::<_, String>(1)?).unwrap_or(ChangeKind::NewItem),
                        at: r.get(2)?,
                        actor: r.get(3)?,
                        mentions_me: r.get(4)?,
                        detail: r.get(5)?,
                        item: ItemRef {
                            id: Some(r.get(6)?),
                            kind,
                            url: item_url(&host, &full, kind, number),
                            repo_full_name: full,
                            number,
                            title: r.get(9)?,
                            state: ItemState::parse(&r.get::<_, String>(10)?),
                        },
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
        .await
    }

    pub async fn prune_change_log(&self) -> StoreResult<()> {
        self.raw_write(|c| {
            let cutoff = crate::now_ms() - 90 * 86_400_000;
            c.execute("DELETE FROM change_log WHERE at < ?1", [cutoff])?;
            c.execute(
                "DELETE FROM change_log WHERE id NOT IN (SELECT id FROM change_log ORDER BY id DESC LIMIT 20000)",
                [],
            )?;
            Ok(())
        })
        .await
    }
}
