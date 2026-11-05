use std::sync::{Arc, Mutex};

use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use zis_core::models::{IssueFilter, Lens, SweepEventKind, UnreadKind};
use zis_core::{Engine, GitHub, Store};

#[derive(Default)]
struct World {
    round: u32,
    queries: Vec<String>,
}

fn repo(id: &str, owner: &str, name: &str) -> Value {
    json!({
        "id": id, "name": name, "nameWithOwner": format!("{owner}/{name}"), "url": format!("https://github.com/{owner}/{name}"),
        "description": null, "isPrivate": false, "isArchived": false, "isFork": false, "hasIssuesEnabled": true,
        "pushedAt": "2026-11-01T00:00:00Z", "viewerPermission": "ADMIN",
        "owner": { "login": owner, "__typename": "User" }, "issues": { "totalCount": 3 }
    })
}

fn issue(
    id: &str,
    repo_id: &str,
    number: i64,
    author: &str,
    updated: &str,
    comments: i64,
    last: Option<&str>,
) -> Value {
    json!({
        "id": id, "number": number, "title": format!("Issue {number}"), "state": "OPEN", "stateReason": null,
        "url": format!("https://github.com/x/y/issues/{number}"), "createdAt": updated, "updatedAt": updated, "closedAt": null,
        "bodyText": "body", "locked": false, "author": { "login": author, "avatarUrl": "" },
        "repository": { "id": repo_id, "nameWithOwner": "x/y" },
        "labels": { "nodes": [ { "id": "L1", "name": "bug", "color": "d73a4a", "description": null } ] },
        "assignees": { "nodes": [] }, "milestone": null,
        "comments": { "totalCount": comments, "nodes": last.map(|a| vec![json!({ "author": { "login": a, "avatarUrl": "" }, "createdAt": updated, "bodyText": "hi" })]).unwrap_or_default() },
        "reactions": { "totalCount": 0 }
    })
}

fn closed_issue(id: &str, repo_id: &str, number: i64) -> Value {
    let mut value = issue(id, repo_id, number, "erin", "2025-06-01T10:00:00Z", 1, Some("erin"));
    value["state"] = json!("CLOSED");
    value["stateReason"] = json!("COMPLETED");
    value["closedAt"] = json!("2025-06-01T10:00:00Z");
    value
}

fn respond(world: &mut World, query: &str) -> Value {
    world.queries.push(query.to_string());
    let rate = json!({ "remaining": 4999, "limit": 5000, "resetAt": "2026-11-05T13:00:00Z" });
    if query.contains("query Viewer") {
        return json!({ "data": { "viewer": { "login": "zed", "name": "Zed", "avatarUrl": "" }, "rateLimit": rate } });
    }
    if query.contains("query OwnedRepos") {
        return json!({ "data": { "viewer": { "repositories": { "pageInfo": { "hasNextPage": false, "endCursor": null }, "nodes": [repo("R_1", "zed", "app"), repo("R_2", "zed", "lib")] } }, "rateLimit": rate } });
    }
    if query.contains("query ContributedRepos") {
        return json!({ "data": { "viewer": { "repositoriesContributedTo": { "pageInfo": { "hasNextPage": false, "endCursor": null }, "nodes": [repo("R_1", "zed", "app"), repo("R_3", "acme", "core")] } }, "rateLimit": rate } });
    }
    if query.contains("query Sweep") {
        let recent = "2026-11-04T10:00:00Z";
        let mut data = serde_json::Map::new();
        data.insert("rateLimit".into(), rate);
        for line in query.lines().filter(|l| l.contains(": node(id:")) {
            let alias = line.trim().split(':').next().unwrap_or("r0").to_string();
            let repo_id = line.split("node(id: \"").nth(1).and_then(|r| r.split('"').next()).unwrap_or("");
            if line.contains("states: [CLOSED]") {
                let next_page = line.contains("after: \"k1\"");
                let page = match (repo_id, next_page) {
                    ("R_1", false) => {
                        json!({ "pageInfo": { "hasNextPage": true, "endCursor": "k1" }, "nodes": [closed_issue("C_1", "R_1", 101)] })
                    }
                    ("R_1", true) => {
                        json!({ "pageInfo": { "hasNextPage": false, "endCursor": null }, "nodes": [closed_issue("C_2", "R_1", 102)] })
                    }
                    ("R_2", _) => {
                        json!({ "pageInfo": { "hasNextPage": false, "endCursor": null }, "nodes": [closed_issue("C_3", "R_2", 201)] })
                    }
                    _ => {
                        data.insert(alias.clone(), Value::Null);
                        continue;
                    }
                };
                data.insert(alias, json!({ "id": repo_id, "issues": page }));
                continue;
            }
            let paged = line.contains("after: \"c1\"");
            let issues = match (repo_id, world.round, paged) {
                ("R_1", 0, false) => {
                    json!({ "pageInfo": { "hasNextPage": true, "endCursor": "c1" }, "nodes": [issue("I_1", "R_1", 1, "alice", recent, 0, None)] })
                }
                ("R_1", 0, true) => {
                    json!({ "pageInfo": { "hasNextPage": false, "endCursor": null }, "nodes": [issue("I_2", "R_1", 2, "zed", recent, 0, None)] })
                }
                ("R_1", _, _) => {
                    json!({ "pageInfo": { "hasNextPage": false, "endCursor": null }, "nodes": [issue("I_1", "R_1", 1, "alice", "2026-11-05T09:00:00Z", 2, Some("bob")), issue("I_9", "R_1", 9, "carol", "2026-11-05T09:30:00Z", 0, None)] })
                }
                ("R_3", _, _) => {
                    data.insert(alias.clone(), Value::Null);
                    continue;
                }
                _ => json!({ "pageInfo": { "hasNextPage": false, "endCursor": null }, "nodes": [] }),
            };
            data.insert(alias, json!({ "id": repo_id, "issues": issues }));
        }
        let errors: Vec<Value> = query
            .lines()
            .filter(|l| l.contains("\"R_3\""))
            .map(|l| json!({ "message": "Could not resolve to a node", "type": "NOT_FOUND", "path": [l.trim().split(':').next().unwrap_or("")] }))
            .collect();
        return json!({ "data": data, "errors": errors });
    }
    json!({ "errors": [{ "message": "unexpected query" }] })
}

async fn serve(world: Arc<Mutex<World>>) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        loop {
            let Ok((mut socket, _)) = listener.accept().await else { break };
            let world = world.clone();
            tokio::spawn(async move {
                let mut buf = Vec::new();
                let mut chunk = [0u8; 8192];
                loop {
                    let n = socket.read(&mut chunk).await.unwrap_or(0);
                    if n == 0 {
                        return;
                    }
                    buf.extend_from_slice(&chunk[..n]);
                    let text = String::from_utf8_lossy(&buf);
                    if let Some(head_end) = text.find("\r\n\r\n") {
                        let len = text[..head_end]
                            .lines()
                            .find_map(|l| {
                                l.to_lowercase()
                                    .strip_prefix("content-length:")
                                    .map(|v| v.trim().parse::<usize>().unwrap_or(0))
                            })
                            .unwrap_or(0);
                        if buf.len() >= head_end + 4 + len {
                            let body: Value = serde_json::from_slice(&buf[head_end + 4..head_end + 4 + len])
                                .unwrap_or(Value::Null);
                            let query = body.get("query").and_then(Value::as_str).unwrap_or("").to_string();
                            let reply = respond(&mut world.lock().unwrap(), &query).to_string();
                            let resp = format!(
                                "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{}",
                                reply.len(),
                                reply
                            );
                            let _ = socket.write_all(resp.as_bytes()).await;
                            return;
                        }
                    }
                }
            });
        }
    });
    format!("http://{addr}")
}

#[tokio::test]
async fn sweeps_discover_page_diff_and_tolerate_missing_repos() {
    let world = Arc::new(Mutex::new(World::default()));
    let base = serve(world.clone()).await;
    let store = Arc::new(Store::open_in_memory().unwrap());
    let mut settings = store.settings().unwrap();
    settings.import_window_days = 3650;
    settings.closed_history = "off".into();
    store.set_settings(&settings).unwrap();
    let gh = GitHub::with_endpoints("test-token", base.clone(), format!("{base}/graphql")).unwrap();
    let engine = Engine::new(gh, store.clone());

    let progress = Arc::new(Mutex::new(Vec::new()));
    let sink = progress.clone();
    let first = engine.sweep(false, move |p| sink.lock().unwrap().push(p)).await.unwrap();
    assert_eq!(store.list_repos().unwrap().len(), 3);
    assert_eq!(first.repos_swept, 2);
    assert_eq!(first.errors.len(), 1, "{:?}", first.errors);
    assert!(first.errors[0].contains("acme/core"));
    assert!(first.events.is_empty());
    assert_eq!(first.rate_limit.as_ref().map(|r| r.remaining), Some(4999));
    assert!(progress.lock().unwrap().len() >= 3);

    let inbox = store
        .list_issues(&IssueFilter { lens: Lens::Inbox, ..Default::default() }, "zed", 30, 50, 0)
        .unwrap();
    assert_eq!(inbox.total, 1, "own issue I_2 starts read, I_1 starts unread");
    assert_eq!(inbox.items[0].id, "I_1");

    {
        let w = world.lock().unwrap();
        let sweep_queries: Vec<&String> = w.queries.iter().filter(|q| q.contains("query Sweep")).collect();
        assert_eq!(sweep_queries.len(), 2, "one batch plus one follow-up page");
        assert!(sweep_queries[0].contains("states: [OPEN]"));
        assert!(sweep_queries[1].contains("after: \"c1\""));
    }

    store.mark_read(&["I_1".to_string()]).unwrap();
    world.lock().unwrap().round = 1;
    let second = engine.sweep(false, |_| {}).await.unwrap();
    let kinds: Vec<SweepEventKind> = second.events.iter().map(|e| e.kind).collect();
    assert!(kinds.contains(&SweepEventKind::NewComment));
    assert!(kinds.contains(&SweepEventKind::NewIssue));
    assert_eq!(second.new_issues, 1);
    assert_eq!(second.new_comments, 1);
    assert_eq!(store.get_issue("I_1", "zed").unwrap().unread, UnreadKind::Comments);
    assert_eq!(store.get_issue("I_9", "zed").unwrap().unread, UnreadKind::New);

    let w = world.lock().unwrap();
    let last = w.queries.iter().rev().find(|q| q.contains("query Sweep")).unwrap();
    let r1 = last.lines().find(|l| l.contains("\"R_1\"")).unwrap();
    let r3 = last.lines().find(|l| l.contains("\"R_3\"")).unwrap();
    assert!(r1.contains("filterBy: { since:"), "incremental sweeps use since");
    assert!(!r1.contains("states: [OPEN]"), "incremental sweeps include closed issues");
    assert!(r3.contains("states: [OPEN]"), "a repo that never swept successfully stays in import mode");
    assert_eq!(store.recent_events(10).unwrap().len(), 2);
}

#[tokio::test]
async fn history_backfill_pages_resumes_and_restarts_on_window_change() {
    let world = Arc::new(Mutex::new(World::default()));
    let base = serve(world.clone()).await;
    let store = Arc::new(Store::open_in_memory().unwrap());
    let mut settings = store.settings().unwrap();
    settings.import_window_days = 3650;
    settings.closed_history = "all".into();
    store.set_settings(&settings).unwrap();
    let gh = GitHub::with_endpoints("test-token", base.clone(), format!("{base}/graphql")).unwrap();
    let engine = Engine::new(gh, store.clone());

    let phases = Arc::new(Mutex::new(Vec::new()));
    let sink = phases.clone();
    let report = engine.sweep(false, move |p| sink.lock().unwrap().push(p.phase)).await.unwrap();
    assert_eq!(report.history_loaded, 3);
    assert!(phases.lock().unwrap().contains(&zis_core::models::SweepPhase::History));
    for id in ["C_1", "C_2", "C_3"] {
        let summary = store.get_issue(id, "zed").unwrap();
        assert_eq!(summary.state, "CLOSED");
        assert_eq!(summary.unread, UnreadKind::None);
    }
    assert!(report.events.iter().all(|e| !e.issue_id.starts_with("C_")));
    let history_queries =
        |w: &World| w.queries.iter().filter(|q| q.contains("states: [CLOSED]")).cloned().collect::<Vec<_>>();
    assert_eq!(history_queries(&world.lock().unwrap()).len(), 2);
    let repos = store.list_repos().unwrap();
    let status = |id: &str| repos.iter().find(|r| r.id == id).unwrap().history.clone();
    assert_eq!(status("R_1"), "done");
    assert_eq!(status("R_2"), "done");
    assert_eq!(status("R_3"), "pending");
    let closed = store
        .list_issues(&IssueFilter { lens: Lens::Closed, ..Default::default() }, "zed", 30, 50, 0)
        .unwrap();
    assert_eq!(closed.total, 3);

    world.lock().unwrap().round = 1;
    engine.sweep(false, |_| {}).await.unwrap();
    let after_second = history_queries(&world.lock().unwrap());
    assert_eq!(after_second.len(), 3, "only the unfinished repository is asked again");
    assert!(!after_second[2].contains("\"R_1\""));

    settings.closed_history = "90d".into();
    store.set_settings(&settings).unwrap();
    engine.sweep(false, |_| {}).await.unwrap();
    let after_window = history_queries(&world.lock().unwrap());
    let last = after_window.last().unwrap();
    assert!(
        last.contains("\"R_1\"") && last.contains("filterBy: { since:"),
        "window change restarts history with a since filter"
    );
}
