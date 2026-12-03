use std::collections::BTreeMap;

use serde_json::{Value, json};
use zis_store::Store;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let path = std::env::args().nth(1).ok_or("usage: export_fixture <copy of zis.db>")?;
    let store = Store::open(path)?;

    let accounts = store.accounts().await?;
    let repos = store.repos().await?;
    let mut labels = BTreeMap::new();
    let mut milestones = BTreeMap::new();
    for r in &repos {
        labels.insert(r.id.to_string(), store.labels(r.id).await?);
        milestones.insert(r.id.to_string(), store.milestones(r.id).await?);
    }

    let rows: Vec<(i64, String, i64, bool)> = store
        .read(|c| {
            let mut stmt = c.prepare(
                "SELECT id, host, involves, last_actor_is_me FROM items WHERE deleted_at IS NULL ORDER BY id",
            )?;
            let rows = stmt
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
        .await?;
    let summaries = store.summaries(rows.iter().map(|r| r.0).collect()).await?;
    let by_id: BTreeMap<i64, _> = summaries.into_iter().map(|s| (s.id, s)).collect();

    let mut items = Vec::new();
    let mut details = BTreeMap::new();
    for (id, host, involves, last_actor_is_me) in rows {
        let Some(s) = by_id.get(&id) else { continue };
        items.push(json!({ "s": s, "involves": involves, "lastActorIsMe": last_actor_is_me, "host": host }));
        details.insert(id.to_string(), serde_json::to_value(store.detail(id).await?)?);
    }

    let me: BTreeMap<String, String> = accounts.iter().map(|a| (a.host.clone(), a.login.clone())).collect();
    let out: Value = json!({
        "me": me,
        "accounts": accounts,
        "repos": repos,
        "labels": labels,
        "milestones": milestones,
        "items": items,
        "details": details,
    });
    println!("{}", serde_json::to_string(&out)?);
    Ok(())
}
