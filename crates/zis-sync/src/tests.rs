use std::sync::Arc;

use secrecy::SecretString;
use serde_json::json;
use wiremock::{
    Mock, MockServer, ResponseTemplate,
    matchers::{body_string_contains, method, path, query_param},
};
use zis_github::Host;
use zis_model::{
    AccountKind, Action, Actor, Affiliation, Change, ChangeKind, ChangeReason, ItemKind, ItemState, Lens,
    OpState, Permission, QueryCtx, Rule, RuleAction, RuleTrigger, Scope, TokenStorage,
    remote::{RemoteItem, RemoteRepo},
};
use zis_store::{ApplyMode, ChangeSet, NewAccount, Store, Submit};

use crate::{Engine, EngineEvent};

fn iso(ms: i64) -> String {
    chrono_like(ms)
}

fn chrono_like(ms: i64) -> String {
    let secs = ms / 1000;
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let (y, m, d) = civil(days);
    format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z", rem / 3600, rem % 3600 / 60, rem % 60)
}

fn civil(z: i64) -> (i64, i64, i64) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (if m <= 2 { y + 1 } else { y }, m, d)
}

fn issue(updated: i64, comments: i64, last_comment: Option<(&str, &str)>) -> serde_json::Value {
    json!({
        "id": "I_1", "number": 7, "url": "https://ghe.test/acme/zbot/issues/7", "title": "Crash on reconnect",
        "body": "It crashes", "state": "OPEN", "stateReason": null, "createdAt": iso(updated - 60_000),
        "updatedAt": iso(updated), "closedAt": null, "locked": false, "authorAssociation": "NONE",
        "viewerCanUpdate": true, "viewerDidAuthor": false,
        "author": { "login": "stranger", "avatarUrl": "" },
        "repository": { "id": "R1", "nameWithOwner": "acme/zbot" },
        "milestone": null,
        "labels": { "nodes": [{ "id": "L1", "name": "bug", "color": "d73a4a", "description": null }] },
        "assignees": { "nodes": [] },
        "comments": { "totalCount": comments, "nodes": last_comment.map(|(who, body)| vec![json!({
            "id": "C1", "url": "", "body": body, "createdAt": iso(updated), "updatedAt": iso(updated), "lastEditedAt": null,
            "isMinimized": false, "minimizedReason": null, "authorAssociation": "NONE", "viewerCanUpdate": false,
            "viewerCanDelete": false, "viewerDidAuthor": false, "author": { "login": who, "avatarUrl": "" }
        })]).unwrap_or_default() },
        "reactions": { "totalCount": 0 },
        "parent": null, "subIssuesSummary": { "total": 0, "completed": 0 }, "issueType": null
    })
}

async fn mount_common(server: &MockServer, top: i64) {
    let ok = |v: serde_json::Value| ResponseTemplate::new(200).set_body_json(v);
    Mock::given(body_string_contains("query Caps"))
        .respond_with(ok(json!({"data": {"issue": {"fields": [{"name": "subIssues"}, {"name": "parent"}, {"name": "issueType"}]}}})))
        .mount(server)
        .await;
    Mock::given(body_string_contains("query DiscoverOwned"))
        .respond_with(ok(json!({"data": {"viewer": {"login": "me", "repositories": {
            "pageInfo": {"hasNextPage": false, "endCursor": null},
            "nodes": [{"id": "R1", "name": "zbot", "owner": {"__typename": "User", "login": "acme"}, "description": null,
                       "isPrivate": false, "isArchived": false, "isFork": false, "hasIssuesEnabled": true,
                       "pushedAt": iso(top), "viewerPermission": "ADMIN"}]}}}})))
        .mount(server)
        .await;
    Mock::given(body_string_contains("query DiscoverContributed"))
        .respond_with(ok(json!({"data": {"viewer": {"repositoriesContributedTo": {"pageInfo": {"hasNextPage": false, "endCursor": null}, "nodes": []}}}})))
        .mount(server)
        .await;
    Mock::given(body_string_contains("query Probe"))
        .respond_with(ok(
            json!({"data": {"nodes": [{"id": "R1", "nameWithOwner": "acme/zbot", "isArchived": false,
            "pushedAt": iso(top), "viewerPermission": "ADMIN", "li": {"nodes": [{"updatedAt": iso(top)}]},
            "oi": {"totalCount": 1}, "lp": {"nodes": []}, "op": {"totalCount": 0}}]}}),
        ))
        .mount(server)
        .await;
    Mock::given(body_string_contains("query RepoPullsPage"))
        .respond_with(ok(json!({"data": {"node": {"pullRequests": {"pageInfo": {"hasNextPage": false, "endCursor": null}, "nodes": []}}}})))
        .mount(server)
        .await;
    Mock::given(body_string_contains("query PrDelta"))
        .respond_with(ok(json!({"data": {"nodes": [{"id": "R1", "pullRequests": {"pageInfo": {"hasNextPage": false, "endCursor": null}, "nodes": []}}]}})))
        .mount(server)
        .await;
    Mock::given(method("GET"))
        .and(path("/notifications"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!([])))
        .mount(server)
        .await;
    Mock::given(body_string_contains("query ItemDetail"))
        .respond_with(ok(json!({"data": {"node": null}})))
        .mount(server)
        .await;
    Mock::given(body_string_contains("query Involved"))
        .respond_with(ok(
            json!({"data": {"search": {"pageInfo": {"hasNextPage": false, "endCursor": null}, "nodes": []}}}),
        ))
        .mount(server)
        .await;
}

#[tokio::test]
async fn sweeps_import_then_pick_up_new_comments() {
    let server = MockServer::start().await;
    let dir = tempfile::tempdir().unwrap();
    let store = Store::open(dir.path().join("zis.db")).unwrap();
    let account = store
        .upsert_account(NewAccount {
            host: "ghe.test".into(),
            user_node_id: "U1".into(),
            login: "me".into(),
            name: None,
            avatar_url: String::new(),
            kind: AccountKind::Pat,
            scopes: vec![],
            secret_ref: "acct:test".into(),
            storage: TokenStorage::File,
        })
        .await
        .unwrap();
    let engine: Arc<Engine> = Engine::new(store.clone(), reqwest::Client::new());
    engine.attach_host(
        account.id,
        Host::custom("ghe.test", &server.uri(), &format!("{}/graphql", server.uri()), &server.uri()),
        "me",
        SecretString::from("tok"),
    );

    let now = zis_store::now_ms();
    mount_common(&server, now - 5_000).await;
    Mock::given(body_string_contains("query RepoIssuesPage"))
        .and(body_string_contains(r#""states":["OPEN"]"#))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"data": {"node": {"issues": {
            "pageInfo": {"hasNextPage": false, "endCursor": null}, "nodes": [issue(now - 5_000, 0, None)]}}}})))
        .mount(&server)
        .await;
    Mock::given(body_string_contains("query RepoIssuesPage"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"data": {"node": {"issues": {
            "pageInfo": {"hasNextPage": false, "endCursor": null}, "nodes": []}}}})))
        .mount(&server)
        .await;

    let report = engine.sweep(false).await.unwrap();
    assert_eq!(report.repos_checked, 1, "{:?}", report.errors);
    let inbox = store.list(QueryCtx::new(Scope::All, Lens::Inbox, ""), 0, 10).await.unwrap();
    assert_eq!(inbox.total, 1);

    server.reset().await;
    let later = zis_store::now_ms();
    mount_common(&server, later).await;
    Mock::given(body_string_contains("query IssueDelta"))
        .respond_with(ResponseTemplate::new(200).set_body_json(
            json!({"data": {"nodes": [{"id": "R1", "issues": {
            "pageInfo": {"hasNextPage": false, "endCursor": null},
            "nodes": [issue(later, 1, Some(("helper", "Can you check this @me?")))]}}]}}),
        ))
        .mount(&server)
        .await;
    Mock::given(body_string_contains("query OpenIds"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"data": {"node": {"issues": {"pageInfo": {"hasNextPage": false, "endCursor": null}, "nodes": [{"id": "I_1"}]}, "pullRequests": {"pageInfo": {"hasNextPage": false, "endCursor": null}, "nodes": []}}}})))
        .mount(&server)
        .await;
    Mock::given(body_string_contains("query RepoIssuesPage"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"data": {"node": {"issues": {
            "pageInfo": {"hasNextPage": false, "endCursor": null}, "nodes": []}}}})))
        .mount(&server)
        .await;

    let mut rx = store.subscribe();
    let report = engine.sweep(false).await.unwrap();
    assert_eq!(report.new_comments, 1, "{:?}", report.errors);
    let mut saw_comment = false;
    while let Ok(set) = rx.try_recv() {
        saw_comment |= set.changes.iter().any(|c| c.kind == ChangeKind::NewComment && c.mentions_me);
    }
    assert!(saw_comment);
    let mentioned = store.list(QueryCtx::new(Scope::All, Lens::Mentioned, ""), 0, 10).await.unwrap();
    assert_eq!(mentioned.total, 1);
}

#[tokio::test]
async fn signing_out_mid_sweep_writes_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let store = Store::open(dir.path().join("zis.db")).unwrap();
    let engine = Engine::new(store.clone(), reqwest::Client::new());
    engine.detach(42);
    assert_eq!(store.epoch(42), 1);
}

fn outside_issue(updated: i64) -> serde_json::Value {
    let mut v = issue(updated, 1, Some(("maintainer", "Thanks, which version?")));
    v["id"] = json!("I_9");
    v["number"] = json!(9);
    v["url"] = json!("https://ghe.test/upstream/lumen/issues/9");
    v["title"] = json!("Theme resets after restart");
    v["author"] = json!({ "login": "me", "avatarUrl": "" });
    v["viewerDidAuthor"] = json!(true);
    v["repository"] = json!({
        "id": "R9", "name": "lumen", "nameWithOwner": "upstream/lumen",
        "owner": {"__typename": "User", "login": "upstream"}, "description": "A static site generator",
        "isPrivate": false, "isArchived": false, "isFork": false, "hasIssuesEnabled": true,
        "pushedAt": iso(updated), "viewerPermission": "READ"
    });
    v["__typename"] = json!("Issue");
    v
}

#[tokio::test]
async fn issues_you_opened_elsewhere_come_home() {
    let server = MockServer::start().await;
    let dir = tempfile::tempdir().unwrap();
    let store = Store::open(dir.path().join("zis.db")).unwrap();
    let account = store
        .upsert_account(NewAccount {
            host: "ghe.test".into(),
            user_node_id: "U1".into(),
            login: "me".into(),
            name: None,
            avatar_url: String::new(),
            kind: AccountKind::Pat,
            scopes: vec![],
            secret_ref: "acct:test".into(),
            storage: TokenStorage::File,
        })
        .await
        .unwrap();
    let engine: Arc<Engine> = Engine::new(store.clone(), reqwest::Client::new());
    engine.attach_host(
        account.id,
        Host::custom("ghe.test", &server.uri(), &format!("{}/graphql", server.uri()), &server.uri()),
        "me",
        SecretString::from("tok"),
    );
    let now = zis_store::now_ms();
    Mock::given(body_string_contains("query Involved"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"data": {"search": {
            "pageInfo": {"hasNextPage": false, "endCursor": null}, "nodes": [outside_issue(now - 2_000)]}}})))
        .with_priority(1)
        .mount(&server)
        .await;
    mount_common(&server, now - 5_000).await;
    Mock::given(body_string_contains("query RepoIssuesPage"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"data": {"node": {"issues": {
            "pageInfo": {"hasNextPage": false, "endCursor": null}, "nodes": []}}}})))
        .mount(&server)
        .await;

    let report = engine.sweep(false).await.unwrap();
    assert!(report.errors.is_empty(), "{:?}", report.errors);
    let repo = store
        .repo_by_name("ghe.test".into(), "upstream".into(), "lumen".into())
        .await
        .unwrap()
        .expect("the repository of your issue is tracked");
    let repo = store.repo(repo).await.unwrap();
    assert!(repo.only_mine);
    assert_eq!(repo.affiliation, zis_model::Affiliation::Participant);
    let created = store.list(QueryCtx::new(Scope::All, Lens::Created, ""), 0, 10).await.unwrap();
    assert_eq!(created.total, 1);
    assert!(created.items[0].needs_reply, "the maintainer asked something");

    let first: Vec<String> = server
        .received_requests()
        .await
        .unwrap()
        .iter()
        .map(|r| String::from_utf8_lossy(&r.body).to_string())
        .filter(|b| b.contains("query Involved"))
        .collect();
    assert_eq!(first.len(), 2, "open threads plus recently closed ones");
    assert!(first.iter().any(|b| b.contains("is:open")));

    server.reset().await;
    Mock::given(body_string_contains("query Involved"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"data": {"search": {
            "pageInfo": {"hasNextPage": false, "endCursor": null}, "nodes": []}}})))
        .with_priority(1)
        .mount(&server)
        .await;
    mount_common(&server, now - 5_000).await;
    engine.sweep(false).await.unwrap();
    let later: Vec<String> = server
        .received_requests()
        .await
        .unwrap()
        .iter()
        .map(|r| String::from_utf8_lossy(&r.body).to_string())
        .filter(|b| b.contains("query Involved"))
        .collect();
    assert_eq!(later.len(), 1);
    assert!(later[0].contains("updated:>="), "later sweeps only ask for what changed");
    assert!(!later.iter().any(|b| b.contains("upstream/lumen") && b.contains("RepoIssuesPage")));
}

#[test]
fn links_to_issues_parse_in_every_common_form() {
    use crate::{parse_item_link, parse_repo_ref};
    let gh = "github.com";
    assert_eq!(
        parse_item_link("https://github.com/tauri-apps/tauri/issues/12", gh),
        Some(("tauri-apps/tauri".into(), 12))
    );
    assert_eq!(
        parse_item_link("github.com/acme/zbot/pull/7#issuecomment-1", gh),
        Some(("acme/zbot".into(), 7))
    );
    assert_eq!(parse_item_link("acme/zbot#33", gh), Some(("acme/zbot".into(), 33)));
    assert_eq!(
        parse_item_link("https://ghe.corp/team/app/issues/4", "ghe.corp"),
        Some(("team/app".into(), 4))
    );
    assert_eq!(parse_item_link("https://github.com/acme/zbot", gh), None);
    assert_eq!(parse_item_link("acme/zbot#0", gh), None);
    assert_eq!(parse_repo_ref("tauri-apps/tauri", gh), Some("tauri-apps/tauri".into()));
    assert_eq!(
        parse_repo_ref("https://github.com/tauri-apps/tauri.git", gh),
        Some("tauri-apps/tauri".into())
    );
    assert_eq!(
        parse_repo_ref("https://github.com/tauri-apps/tauri/issues/new", gh),
        Some("tauri-apps/tauri".into())
    );
    assert_eq!(parse_repo_ref("tauri desktop", gh), None);
}

fn lumen_repo() -> serde_json::Value {
    json!({
        "id": "R9", "name": "lumen", "nameWithOwner": "upstream/lumen",
        "owner": {"__typename": "User", "login": "upstream"}, "description": null,
        "isPrivate": false, "isArchived": false, "isFork": false, "hasIssuesEnabled": true,
        "pushedAt": null, "viewerPermission": "READ"
    })
}

fn stranger_issue(updated: i64) -> serde_json::Value {
    let mut v = issue(updated, 3, Some(("someone", "Same here")));
    v["id"] = json!("I_12");
    v["number"] = json!(12);
    v["url"] = json!("https://ghe.test/upstream/lumen/issues/12");
    v["title"] = json!("Search index grows without limit");
    v["__typename"] = json!("Issue");
    v["repository"] = json!({"id": "R9", "nameWithOwner": "upstream/lumen"});
    v
}

async fn ghe_engine(server: &MockServer) -> (tempfile::TempDir, Store, Arc<Engine>) {
    let dir = tempfile::tempdir().unwrap();
    let store = Store::open(dir.path().join("zis.db")).unwrap();
    let account = store
        .upsert_account(NewAccount {
            host: "ghe.test".into(),
            user_node_id: "U1".into(),
            login: "me".into(),
            name: None,
            avatar_url: String::new(),
            kind: AccountKind::Pat,
            scopes: vec![],
            secret_ref: "acct:test".into(),
            storage: TokenStorage::File,
        })
        .await
        .unwrap();
    let engine: Arc<Engine> = Engine::new(store.clone(), reqwest::Client::new());
    engine.attach_host(
        account.id,
        Host::custom("ghe.test", &server.uri(), &format!("{}/graphql", server.uri()), &server.uri()),
        "me",
        SecretString::from("tok"),
    );
    (dir, store, engine)
}

async fn mount_subscription(server: &MockServer, now: i64) {
    Mock::given(method("GET"))
        .and(path("/notifications"))
        .and(query_param("participating", "false"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!([{
            "id": "T1", "reason": "manual", "updated_at": iso(now),
            "subject": {"url": format!("{}/repos/upstream/lumen/issues/12", server.uri()), "type": "Issue"},
            "repository": {"node_id": "R9", "full_name": "upstream/lumen"}
        }])))
        .with_priority(1)
        .mount(server)
        .await;
    let mut repo = lumen_repo();
    repo["issueOrPullRequest"] = stranger_issue(now - 1_000);
    Mock::given(body_string_contains("query ItemByNumber"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"data": {"repository": repo}})))
        .mount(server)
        .await;
    Mock::given(body_string_contains("query NodesRefresh"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_json(json!({"data": {"nodes": [stranger_issue(now - 1_000)]}})),
        )
        .mount(server)
        .await;
}

#[tokio::test]
async fn threads_you_subscribed_to_by_hand_are_followed_until_you_stop() {
    let server = MockServer::start().await;
    let (_dir, store, engine) = ghe_engine(&server).await;
    let now = zis_store::now_ms();
    mount_subscription(&server, now).await;
    mount_common(&server, now - 5_000).await;
    Mock::given(body_string_contains("query RepoIssuesPage"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"data": {"node": {"issues": {
            "pageInfo": {"hasNextPage": false, "endCursor": null}, "nodes": []}}}})))
        .mount(&server)
        .await;

    let report = engine.sweep(false).await.unwrap();
    assert!(report.errors.is_empty(), "{:?}", report.errors);
    let id = store
        .find_item("ghe.test".into(), "upstream/lumen".into(), 12)
        .await
        .unwrap()
        .expect("the subscribed thread comes home");
    let summary = store.summaries(vec![id]).await.unwrap().pop().unwrap();
    assert!(summary.following);
    assert!(!summary.needs_reply);
    let repo = store.repo(summary.repo_id).await.unwrap();
    assert!(repo.only_mine);

    assert!(!engine.set_following(id, false).await.unwrap().is_some_and(|s| s.following));
    assert!(store.find_item("ghe.test".into(), "upstream/lumen".into(), 12).await.unwrap().is_none());
    store.raw_write(|c| zis_store::settings::kv_set(c, "subs_since:1", "0")).await.unwrap();
    engine.sweep(false).await.unwrap();
    assert!(
        store.find_item("ghe.test".into(), "upstream/lumen".into(), 12).await.unwrap().is_none(),
        "a thread you stopped following isn't brought back"
    );
}

#[tokio::test]
async fn new_issues_from_a_template_ask_github_to_apply_it() {
    let server = MockServer::start().await;
    let (_dir, store, engine) = ghe_engine(&server).await;
    let now = zis_store::now_ms();
    Mock::given(body_string_contains("query RepoByName"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"data": {"repository": lumen_repo()}})))
        .mount(&server)
        .await;
    Mock::given(body_string_contains("mutation CreateFromTemplate"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"data": {"createIssue": {
            "issue": {"id": "I_12", "number": 12}}}})))
        .mount(&server)
        .await;
    let mut mine = stranger_issue(now);
    mine["author"] = json!({"login": "me", "avatarUrl": ""});
    mine["comments"] = json!({"totalCount": 0, "nodes": []});
    Mock::given(body_string_contains("query NodesRefresh"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"data": {"nodes": [mine]}})))
        .mount(&server)
        .await;
    let created = engine
        .create_issue(zis_model::NewIssueInput {
            repo_id: None,
            host: Some("ghe.test".into()),
            repo_full_name: Some("upstream/lumen".into()),
            title: "[Bug]: Search index grows".into(),
            body: "### Version\n\n2.0".into(),
            labels: vec![],
            assignees: vec![],
            milestone_id: None,
            template: Some("Bug report".into()),
        })
        .await
        .unwrap();
    assert_eq!(created.number, 12);
    let bodies: Vec<String> = server
        .received_requests()
        .await
        .unwrap()
        .iter()
        .map(|r| String::from_utf8_lossy(&r.body).to_string())
        .collect();
    assert!(
        bodies.iter().any(|b| b.contains("CreateFromTemplate") && b.contains("\"template\":\"Bug report\""))
    );
    assert!(
        !server
            .received_requests()
            .await
            .unwrap()
            .iter()
            .any(|r| r.method == wiremock::http::Method::POST && r.url.path().ends_with("/issues"))
    );
    assert!(store.repo(created.repo_id).await.unwrap().only_mine);
}

async fn signed_in(server: &MockServer, dir: &tempfile::TempDir) -> (Arc<Engine>, Store, i64) {
    let store = Store::open(dir.path().join("zis.db")).unwrap();
    let account = store
        .upsert_account(NewAccount {
            host: "ghe.test".into(),
            user_node_id: "U1".into(),
            login: "me".into(),
            name: None,
            avatar_url: String::new(),
            kind: AccountKind::Pat,
            scopes: vec![],
            secret_ref: "acct:test".into(),
            storage: TokenStorage::File,
        })
        .await
        .unwrap();
    let engine = Engine::new(store.clone(), reqwest::Client::new());
    attach(&engine, account.id, server);
    (engine, store, account.id)
}

fn attach(engine: &Engine, account: i64, server: &MockServer) {
    engine.attach_host(
        account,
        Host::custom("ghe.test", &server.uri(), &format!("{}/graphql", server.uri()), &server.uri()),
        "me",
        SecretString::from("tok"),
    );
}

fn remote(node: &str, name: &str, permission: Permission) -> RemoteRepo {
    RemoteRepo {
        node_id: node.into(),
        owner: "acme".into(),
        name: name.into(),
        description: None,
        is_private: false,
        is_archived: false,
        is_fork: false,
        has_issues: true,
        pushed_at: Some(1),
        viewer_permission: Some(permission),
    }
}

fn plain_issue(node: &str, number: i64) -> RemoteItem {
    let now = zis_store::now_ms();
    RemoteItem {
        node_id: node.into(),
        kind: ItemKind::Issue,
        number,
        url: String::new(),
        title: format!("Crash {number}"),
        body: String::new(),
        body_html: None,
        state: ItemState::Open,
        state_reason: None,
        author: Some(Actor { login: "stranger".into(), avatar_url: String::new() }),
        author_association: None,
        created_at: now,
        updated_at: now,
        closed_at: None,
        locked: false,
        milestone: None,
        issue_type: None,
        parent: None,
        sub_total: 0,
        sub_completed: 0,
        comment_count: 0,
        reaction_count: 0,
        labels: vec![],
        assignees: vec![],
        last_comments: vec![],
        viewer_can_update: false,
        viewer_did_author: false,
        viewer_can_close: None,
        viewer_can_reopen: None,
        pr: None,
    }
}

async fn repos_with_issue(store: &Store, account: i64, repos: Vec<(RemoteRepo, RemoteItem)>) -> Vec<i64> {
    let found = repos.iter().map(|(r, _)| (r.clone(), Affiliation::Manual)).collect();
    store.apply_discovery(account, 0, "ghe.test".into(), found, false, false).await.unwrap();
    let mut out = Vec::new();
    for (r, issue) in repos {
        let number = issue.number;
        let repo =
            store.repo_by_name("ghe.test".into(), "acme".into(), r.name.clone()).await.unwrap().unwrap();
        store.apply_items(account, 0, repo, vec![issue], ApplyMode::Targeted).await.unwrap();
        let full = format!("acme/{}", r.name);
        out.push(store.find_item("ghe.test".into(), full, number).await.unwrap().unwrap());
    }
    out
}

async fn op_states(store: &Store) -> Vec<(OpState, Option<String>)> {
    store.ops().await.unwrap().into_iter().map(|o| (o.state, o.error)).collect()
}

async fn settle(store: &Store, want: impl Fn(&[(OpState, Option<String>)]) -> bool) {
    for _ in 0..100 {
        if want(&op_states(store).await) {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    panic!("the outbox never got there: {:?}", op_states(store).await);
}

#[tokio::test]
async fn a_comment_waits_for_you_to_sign_in_again() {
    let server = MockServer::start().await;
    let dir = tempfile::tempdir().unwrap();
    let (engine, store, account) = signed_in(&server, &dir).await;
    let repos = vec![(remote("R1", "zbot", Permission::Admin), plain_issue("I_1", 7))];
    let item = repos_with_issue(&store, account, repos).await[0];
    Mock::given(method("POST")).respond_with(ResponseTemplate::new(401)).mount(&server).await;
    store
        .submit(Submit {
            action: Action::Comment { item_id: item, body: "On it".into(), reply_to: None },
            account: None,
            undo_ms: 0,
        })
        .await
        .unwrap();
    tokio::spawn(engine.clone().run_outbox());
    settle(&store, |ops| {
        ops.iter().any(|(_, e)| e.as_deref().is_some_and(|e| e.contains("sign in to GitHub again")))
    })
    .await;

    server.reset().await;
    Mock::given(body_string_contains("On it"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "data": { "addComment": {
            "commentEdge": { "node": { "id": "C9", "url": "", "body": "On it", "createdAt": iso(1000),
                "updatedAt": iso(1000), "lastEditedAt": null, "isMinimized": false, "minimizedReason": null,
                "authorAssociation": "NONE", "viewerCanUpdate": true, "viewerCanDelete": true,
                "viewerDidAuthor": true, "author": { "login": "me", "avatarUrl": "" } } } } } })))
        .expect(1)
        .mount(&server)
        .await;
    attach(&engine, account, &server);
    engine.resume_outbox().await;
    settle(&store, |ops| ops.iter().all(|(s, _)| *s == OpState::Done)).await;
    engine.shutdown();
}

#[tokio::test]
async fn a_refused_comment_hands_the_text_back() {
    let server = MockServer::start().await;
    let dir = tempfile::tempdir().unwrap();
    let (engine, store, account) = signed_in(&server, &dir).await;
    let repos = vec![(remote("R1", "zbot", Permission::Read), plain_issue("I_1", 7))];
    let item = repos_with_issue(&store, account, repos).await[0];
    Mock::given(method("POST"))
        .respond_with(ResponseTemplate::new(403).set_body_json(json!({ "message": "Locked" })))
        .mount(&server)
        .await;
    let mut rx = engine.subscribe();
    store
        .submit(Submit {
            action: Action::Comment { item_id: item, body: "A long answer".into(), reply_to: None },
            account: None,
            undo_ms: 0,
        })
        .await
        .unwrap();
    tokio::spawn(engine.clone().run_outbox());
    let lost = tokio::time::timeout(std::time::Duration::from_secs(5), async {
        loop {
            if let Ok(EngineEvent::Op(op)) = rx.recv().await
                && op.state == OpState::Failed
            {
                return op.lost_text;
            }
        }
    })
    .await
    .unwrap();
    assert_eq!(lost.as_deref(), Some("A long answer"));
    engine.shutdown();
}

#[tokio::test]
async fn rules_leave_repositories_you_cant_label_alone() {
    let server = MockServer::start().await;
    let dir = tempfile::tempdir().unwrap();
    let (engine, store, account) = signed_in(&server, &dir).await;
    let repos = vec![
        (remote("R1", "zbot", Permission::Admin), plain_issue("I_1", 1)),
        (remote("R2", "lumen", Permission::Read), plain_issue("I_2", 2)),
    ];
    let ids = repos_with_issue(&store, account, repos).await;
    let (own, outside) = (ids[0], ids[1]);
    store
        .save_rule(Rule {
            id: "r".into(),
            name: "Triage".into(),
            enabled: true,
            scope: Scope::All,
            query: String::new(),
            trigger: RuleTrigger::NewItem,
            actions: vec![RuleAction::AddLabel { name: "triage".into() }],
            fire_count: 0,
            last_fired_at: None,
            position: 0,
        })
        .await
        .unwrap();
    let change = |id| Change {
        kind: ChangeKind::NewItem,
        item_id: id,
        item_kind: ItemKind::Issue,
        repo_id: 0,
        repo_full_name: "acme/x".into(),
        number: 1,
        title: "Crash".into(),
        actor: None,
        at: 0,
        mentions_me: false,
        detail: None,
    };
    let set = ChangeSet {
        seq: 1,
        reason: ChangeReason::Sync,
        upserted: vec![own, outside],
        removed: vec![],
        details: vec![],
        repos: vec![],
        domains: vec![],
        counts_dirty: false,
        changes: vec![change(own), change(outside)],
    };
    engine.apply_rules(&set).await;
    let touched: Vec<i64> = store.ops().await.unwrap().into_iter().flat_map(|o| o.item_ids).collect();
    assert_eq!(touched, vec![own]);
}
