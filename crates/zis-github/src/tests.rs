use std::time::Duration;

use secrecy::SecretString;
use serde_json::json;
use tokio_util::sync::CancellationToken;
use wiremock::{
    Mock, MockServer, ResponseTemplate,
    matchers::{method, path},
};

use crate::*;

fn client(server: &MockServer, timeout_ms: u64) -> GithubClient {
    let http = reqwest::Client::builder().timeout(Duration::from_millis(timeout_ms)).build().unwrap();
    let host = Host::custom("ghe.test", &server.uri(), &format!("{}/graphql", server.uri()), &server.uri());
    let c = GithubClient::new(http, host, SecretString::from("t0ken"));
    *c.caps.lock().unwrap() = Caps::modern();
    c
}

#[test]
fn hosts_resolve_endpoints() {
    let dotcom = Host::new("github.com");
    assert_eq!(dotcom.graphql, "https://api.github.com/graphql");
    let ghes = Host::new("https://git.corp.example/");
    assert_eq!(ghes.api, "https://git.corp.example/api/v3");
    assert_eq!(ghes.graphql, "https://git.corp.example/api/graphql");
    let cloud = Host::new("acme.ghe.com");
    assert_eq!(cloud.api, "https://api.acme.ghe.com");
}

#[test]
fn capability_blocks_are_stripped_for_legacy_hosts() {
    let modern = docs::issue_delta(Caps::modern());
    assert!(modern.contains("subIssuesSummary"));
    assert!(modern.contains("issueType"));
    let legacy = docs::issue_delta(Caps::default());
    assert!(!legacy.contains("subIssuesSummary"));
    assert!(!legacy.contains("issueType"));
    assert!(!legacy.contains("#["));
}

#[test]
fn documents_are_stable() {
    insta::assert_snapshot!("probe", docs::probe());
    insta::assert_snapshot!("issue_delta_modern", docs::issue_delta(Caps::modern()));
    insta::assert_snapshot!("item_detail_legacy", docs::item_detail(Caps::default()));
}

#[tokio::test]
async fn probe_maps_found_and_missing_repos() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/graphql"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "data": {
                "rateLimit": { "cost": 1, "remaining": 4990, "resetAt": "2030-01-01T00:00:00Z", "limit": 5000 },
                "nodes": [
                    { "id": "R1", "nameWithOwner": "acme/zbot", "isArchived": false, "pushedAt": "2026-11-30T10:00:00Z",
                      "viewerPermission": "ADMIN",
                      "li": { "nodes": [{ "updatedAt": "2026-11-30T09:00:00Z" }] }, "oi": { "totalCount": 4 },
                      "lp": { "nodes": [] }, "op": { "totalCount": 0 } },
                    null
                ]
            },
            "errors": [{ "type": "NOT_FOUND", "path": ["nodes", 1], "message": "Could not resolve" }]
        })))
        .mount(&server)
        .await;
    let c = client(&server, 5000);
    let batch = c.probe(&["R1".into(), "R2".into()], &CancellationToken::new()).await.unwrap();
    assert_eq!(batch.found.len(), 1);
    assert_eq!(batch.found[0].open_issues, 4);
    assert!(batch.found[0].issue_top.is_some());
    assert_eq!(batch.missing.len(), 1);
    assert!(batch.missing[0].1.as_ref().unwrap().is_not_found());
    assert_eq!(c.governor.budget().unwrap().remaining, 4990);
}

#[tokio::test]
async fn unauthorized_is_reported() {
    let server = MockServer::start().await;
    Mock::given(method("POST")).respond_with(ResponseTemplate::new(401)).mount(&server).await;
    let err = client(&server, 5000).viewer(&CancellationToken::new()).await.unwrap_err();
    assert!(err.is_auth());
}

#[tokio::test]
async fn secondary_limits_cool_down_the_governor() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .respond_with(ResponseTemplate::new(403).insert_header("retry-after", "30").set_body_json(json!({
            "message": "You have exceeded a secondary rate limit"
        })))
        .mount(&server)
        .await;
    let c = client(&server, 5000);
    let err = c.probe(&["R1".into()], &CancellationToken::new()).await.unwrap_err();
    assert!(matches!(err, GhError::Secondary { retry_after_ms: 30_000 }));
    let again = c.probe(&["R1".into()], &CancellationToken::new()).await.unwrap_err();
    assert!(matches!(again, GhError::Deferred { .. }), "background work waits out the cooldown");
}

#[tokio::test]
async fn mutations_are_never_resent_after_a_timeout() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_delay(Duration::from_millis(400))
                .set_body_json(json!({"data": {}})),
        )
        .expect(1)
        .mount(&server)
        .await;
    let c = client(&server, 100);
    let err = c.add_comment("I_1", "hello", &CancellationToken::new()).await.unwrap_err();
    assert!(matches!(err, GhError::Timeout { maybe_applied: true }));
}

#[tokio::test]
async fn queries_retry_on_bad_gateway() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .respond_with(ResponseTemplate::new(502))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "data": { "viewer": { "id": "U1", "login": "me", "name": null, "avatarUrl": "" } }
        })))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/user"))
        .respond_with(
            ResponseTemplate::new(200)
                .insert_header("x-oauth-scopes", "repo, read:org")
                .set_body_json(json!({})),
        )
        .mount(&server)
        .await;
    let v = client(&server, 5000).viewer(&CancellationToken::new()).await.unwrap();
    assert_eq!(v.login, "me");
    assert_eq!(v.scopes, vec!["repo", "read:org"]);
}

#[tokio::test]
async fn item_detail_parses_pull_requests() {
    let server = MockServer::start().await;
    let fixture: serde_json::Value =
        serde_json::from_str(include_str!("../tests/fixtures/pr_detail.json")).unwrap();
    Mock::given(method("POST"))
        .respond_with(ResponseTemplate::new(200).set_body_json(fixture))
        .mount(&server)
        .await;
    let (repo, detail) = client(&server, 5000)
        .item_detail("PR_1", Priority::Interactive, &CancellationToken::new())
        .await
        .unwrap();
    assert_eq!(repo.as_deref(), Some("R1"));
    assert_eq!(detail.item.kind, zis_model::ItemKind::Pr);
    let pr = detail.item.pr.as_ref().unwrap();
    assert!(pr.review_requests.iter().any(|r| r.reviewer == "me"));
    assert_eq!(detail.checks.len(), 2);
    assert_eq!(detail.timeline.len(), 2);
    assert_eq!(detail.comments.len(), 1);
    assert_eq!(detail.merge_methods, vec![zis_model::MergeMethod::Squash]);
}

#[tokio::test]
async fn device_start_explains_setup_mistakes() {
    let server = MockServer::start().await;
    let host = Host::custom("ghe.test", &server.uri(), &format!("{}/graphql", server.uri()), &server.uri());
    let http = reqwest::Client::new();
    Mock::given(method("POST"))
        .and(path("/login/device/code"))
        .and(wiremock::matchers::body_string_contains("off-id"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "error": "device_flow_disabled",
            "error_description": "Device Flow must be explicitly enabled for this App"
        })))
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/login/device/code"))
        .and(wiremock::matchers::body_string_contains("bad-id"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "error": "incorrect_client_credentials",
            "error_description": "The client_id is not valid."
        })))
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/login/device/code"))
        .and(wiremock::matchers::body_string_contains("gone-id"))
        .respond_with(ResponseTemplate::new(404))
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/login/device/code"))
        .and(wiremock::matchers::body_string_contains("good-id"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "device_code": "dc",
            "user_code": "WDJB-MJHT",
            "verification_uri": "https://github.com/login/device",
            "expires_in": 900,
            "interval": 5
        })))
        .mount(&server)
        .await;

    let message = |r: GhResult<auth::DeviceCode>| match r {
        Err(GhError::Validation(m)) => m,
        other => panic!("expected a validation error, got {other:?}"),
    };
    assert_eq!(message(auth::device_start(&http, &host, "off-id").await), auth::DEVICE_FLOW_OFF);
    assert_eq!(message(auth::device_start(&http, &host, "bad-id").await), auth::UNKNOWN_CLIENT);
    assert_eq!(message(auth::device_start(&http, &host, "gone-id").await), auth::UNKNOWN_CLIENT);
    let code = auth::device_start(&http, &host, "good-id").await.unwrap();
    assert_eq!(code.user_code, "WDJB-MJHT");
}
