use std::time::Duration;

use secrecy::SecretString;
use serde_json::json;
use tokio_util::sync::CancellationToken;
use wiremock::{
    Mock, MockServer, ResponseTemplate,
    matchers::{body_bytes, header, method, path, query_param},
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
    assert!(modern.contains("viewerCanReopen"));
    let legacy = docs::issue_delta(Caps::default());
    assert!(!legacy.contains("subIssuesSummary"));
    assert!(!legacy.contains("issueType"));
    assert!(!legacy.contains("viewerCanReopen"));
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

const BUG_FORM: &str = r#"name: Bug report
description: Something is broken
title: "[Bug]: "
labels: ["bug", "triage"]
body:
  - type: markdown
    attributes:
      value: |
        Thanks for taking the time to fill this out!
  - type: input
    id: version
    attributes:
      label: Version
      placeholder: 1.2.3
    validations:
      required: true
  - type: textarea
    id: logs
    attributes:
      label: Logs
      render: shell
  - type: dropdown
    id: os
    attributes:
      label: Operating system
      multiple: true
      options:
        - Windows
        - macOS
        - Linux
      default: 2
  - type: checkboxes
    id: terms
    attributes:
      label: Before you post
      options:
        - label: I searched for duplicates
          required: true
        - label: I can help fix it
  - type: unknown
    attributes:
      label: Skipped
"#;

const FEATURE_MD: &str = "---\nname: Feature request\nabout: Suggest an idea\ntitle: ''\nlabels: enhancement, idea\n---\n\n**Describe the idea**\n";

#[test]
fn issue_templates_read_forms_markdown_and_config() {
    let parsed = crate::parse_templates(vec![
        ("feature.md".into(), FEATURE_MD.into()),
        ("bug.yml".into(), BUG_FORM.into()),
        ("config.yml".into(), "blank_issues_enabled: false\ncontact_links:\n  - name: Questions\n    url: https://github.com/acme/zbot/discussions\n    about: Ask here\n  - name: Bad\n    url: javascript:alert(1)\n".into()),
        ("notes.txt".into(), "ignored".into()),
    ]);
    assert!(!parsed.blank_allowed);
    assert_eq!(parsed.contact_links.len(), 1, "only web links survive");
    assert_eq!(parsed.contact_links[0].name, "Questions");
    assert_eq!(parsed.templates.len(), 2);

    let bug = &parsed.templates[0];
    assert_eq!(bug.name, "Bug report");
    assert_eq!(bug.title.as_deref(), Some("[Bug]: "));
    assert_eq!(bug.labels, vec!["bug", "triage"]);
    let kinds: Vec<_> = bug.fields.iter().map(|f| f.kind).collect();
    use zis_model::FormFieldKind::*;
    assert_eq!(kinds, vec![Markdown, Input, Textarea, Dropdown, Checkboxes]);
    assert!(bug.fields[1].required);
    assert_eq!(bug.fields[1].placeholder.as_deref(), Some("1.2.3"));
    assert_eq!(bug.fields[2].render.as_deref(), Some("shell"));
    assert!(bug.fields[3].multiple);
    assert_eq!(bug.fields[3].default_index, Some(2));
    assert!(bug.fields[4].options[0].required);
    assert!(!bug.fields[4].options[1].required);

    let feature = &parsed.templates[1];
    assert_eq!(feature.name, "Feature request");
    assert_eq!(feature.title, None);
    assert_eq!(feature.labels, vec!["enhancement", "idea"]);
    assert_eq!(feature.body.as_deref(), Some("**Describe the idea**"));
    assert!(feature.fields.is_empty());
}

#[test]
fn markdown_templates_without_front_matter_keep_their_text() {
    let parsed = crate::parse_templates(vec![("ISSUE_TEMPLATE.md".into(), "## Steps\n\n1.\n".into())]);
    assert!(parsed.blank_allowed);
    assert_eq!(parsed.templates[0].name, "ISSUE TEMPLATE");
    assert_eq!(parsed.templates[0].body.as_deref(), Some("## Steps\n\n1."));
}

#[test]
fn similar_issue_search_keeps_the_telling_words() {
    assert_eq!(
        crate::similar_terms("The app crashes when I open the settings on Windows", 4),
        vec!["crashes", "open", "settings", "windows"]
    );
    assert!(crate::similar_terms("it is a bug", 4) == vec!["bug"]);
    assert!(crate::similar_terms("a b", 4).is_empty());
}

#[test]
fn involved_queries_narrow_by_state_and_time() {
    let q = crate::involved_query("octo", None, true, false);
    assert!(q.contains("involves:octo") && q.contains("is:open") && !q.contains("updated:"));
    let q = crate::involved_query("octo", Some(0), false, true);
    assert!(q.contains("updated:>=1970-01-01T00:00:00Z") && q.contains("is:issue"));
}

#[tokio::test]
async fn involved_search_splits_repository_and_item() {
    let server = MockServer::start().await;
    let node = serde_json::json!({
        "__typename": "Issue", "id": "I_9", "number": 9, "url": "https://ghe.test/upstream/lumen/issues/9",
        "title": "Theme resets", "body": "", "state": "CLOSED", "stateReason": "COMPLETED",
        "createdAt": "2026-12-01T00:00:00Z", "updatedAt": "2026-12-02T00:00:00Z", "closedAt": "2026-12-02T00:00:00Z",
        "locked": false, "authorAssociation": "NONE", "viewerCanUpdate": true, "viewerDidAuthor": true,
        "viewerCanClose": false, "viewerCanReopen": false, "author": {"login": "me", "avatarUrl": ""},
        "repository": {"id": "R9", "name": "lumen", "nameWithOwner": "upstream/lumen",
            "owner": {"__typename": "Organization", "login": "upstream"}, "description": null, "isPrivate": false,
            "isArchived": false, "isFork": false, "hasIssuesEnabled": true, "pushedAt": null, "viewerPermission": "READ"},
        "milestone": null, "labels": {"nodes": []}, "assignees": {"nodes": []},
        "comments": {"totalCount": 0, "nodes": []}, "reactions": {"totalCount": 0}
    });
    Mock::given(method("POST"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({"data": {"search": {
            "pageInfo": {"hasNextPage": true, "endCursor": "c2"}, "nodes": [node, null]}}})))
        .mount(&server)
        .await;
    let page =
        client(&server, 2000).search_involved("involves:me", None, &CancellationToken::new()).await.unwrap();
    assert_eq!(page.next.as_deref(), Some("c2"));
    assert_eq!(page.hits.len(), 1);
    let (repo, item) = &page.hits[0];
    assert_eq!((repo.owner.as_str(), repo.name.as_str()), ("upstream", "lumen"));
    assert_eq!(repo.viewer_permission, Some(zis_model::Permission::Read));
    assert_eq!(item.number, 9);
    assert_eq!(item.viewer_can_reopen, Some(false), "a maintainer closed it");
}

#[tokio::test]
async fn issue_templates_fall_back_to_the_owner_defaults() {
    use wiremock::matchers::body_string_contains;
    let server = MockServer::start().await;
    Mock::given(body_string_contains("query IssueTemplates"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({"data": {"repository": {
            "upper": null, "lower": null, "single": null, "rootSingle": null, "docsSingle": null}}})))
        .mount(&server)
        .await;
    Mock::given(body_string_contains("query OrgTemplates"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({"data": {"repository": {
            "upper": {"entries": [
                {"name": "bug.yml", "type": "blob", "object": {"text": BUG_FORM, "isTruncated": false}},
                {"name": "huge.md", "type": "blob", "object": {"text": "x", "isTruncated": true}},
                {"name": "nested", "type": "tree", "object": {}}
            ]},
            "root": null}}})))
        .mount(&server)
        .await;
    let t = client(&server, 2000).issue_templates("acme/zbot", &CancellationToken::new()).await.unwrap();
    assert_eq!(t.templates.len(), 1);
    assert_eq!(t.templates[0].name, "Bug report");
}

#[tokio::test]
async fn template_issues_go_through_graphql_and_fall_back_when_unsupported() {
    use wiremock::matchers::body_string_contains;
    let server = MockServer::start().await;
    Mock::given(body_string_contains("\"template\":\"Bug report\""))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({"data": {"createIssue": {
            "issue": {"id": "I_new", "number": 41}}}})))
        .mount(&server)
        .await;
    Mock::given(body_string_contains("\"template\":\"Old host\""))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({"errors": [{
            "message": "InputObject 'CreateIssueInput' doesn't accept argument 'issueTemplate'"}]})))
        .mount(&server)
        .await;
    let c = client(&server, 2000);
    let cancel = CancellationToken::new();
    match c.create_issue_from_template("R1", "Crash", "Body", "Bug report", &cancel).await.unwrap() {
        crate::TemplateCreate::Created(id, n) => assert_eq!((id.as_str(), n), ("I_new", 41)),
        crate::TemplateCreate::Unsupported => panic!("should be created"),
    }
    assert!(matches!(
        c.create_issue_from_template("R1", "Crash", "Body", "Old host", &cancel).await.unwrap(),
        crate::TemplateCreate::Unsupported
    ));
}

fn png() -> Vec<u8> {
    vec![0x89, b'P', b'N', b'G']
}

#[test]
fn uploads_have_a_host_everywhere_but_on_enterprise_server() {
    assert_eq!(Host::new("github.com").uploads.as_deref(), Some("https://uploads.github.com"));
    assert_eq!(Host::new("acme.ghe.com").uploads.as_deref(), Some("https://uploads.acme.ghe.com"));
    assert_eq!(Host::new("git.corp.example").uploads, None);
}

#[tokio::test]
async fn images_upload_where_you_can_write() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/repos/acme/zbot"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_json(json!({ "id": 4400000001u64, "permissions": { "push": true } })),
        )
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/user-attachments/assets"))
        .and(query_param("name", "shot one.png"))
        .and(query_param("content_type", "image/png"))
        .and(query_param("repository_id", "4400000001"))
        .and(header("content-type", "application/octet-stream"))
        .and(header("authorization", "Bearer t0ken"))
        .and(body_bytes(png()))
        .respond_with(
            ResponseTemplate::new(201)
                .insert_header("x-ratelimit-remaining", "3")
                .set_body_json(json!({ "url": "https://github.com/user-attachments/assets/abc" })),
        )
        .expect(1)
        .mount(&server)
        .await;
    let c = client(&server, 5000);
    let url = c.upload_asset("acme/zbot", "shot one.png", png(), &CancellationToken::new()).await.unwrap();
    assert_eq!(url, "https://github.com/user-attachments/assets/abc");
    assert_ne!(c.governor.budget().map(|b| b.remaining), Some(3));
}

#[tokio::test]
async fn images_stay_home_without_write_access() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/repos/upstream/lumen"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_json(json!({ "id": 9, "permissions": { "push": false, "triage": true } })),
        )
        .mount(&server)
        .await;
    Mock::given(method("POST")).respond_with(ResponseTemplate::new(500)).expect(0).mount(&server).await;
    let c = client(&server, 5000);
    let cancel = CancellationToken::new();
    let err = c.upload_asset("upstream/lumen", "shot.png", png(), &cancel).await.unwrap_err();
    assert!(err.to_string().contains("write access to upstream/lumen"), "{err}");
    let err = c.upload_asset("upstream/lumen", "log.txt", png(), &cancel).await.unwrap_err();
    assert!(matches!(err, GhError::Validation(_)));
    let err = c.upload_asset("upstream/lumen", "empty.png", vec![], &cancel).await.unwrap_err();
    assert!(err.to_string().contains("empty"));
    let big = vec![0; MAX_ASSET_BYTES + 1];
    let err = c.upload_asset("upstream/lumen", "big.png", big, &cancel).await.unwrap_err();
    assert!(err.to_string().contains("10 MB"));
}

#[tokio::test]
async fn a_refused_upload_says_why() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/repos/acme/zbot"))
        .respond_with(
            ResponseTemplate::new(200).set_body_json(json!({ "id": 1, "permissions": { "push": true } })),
        )
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .respond_with(ResponseTemplate::new(404).set_body_json(json!({ "message": "Not Found" })))
        .mount(&server)
        .await;
    let err = client(&server, 5000)
        .upload_asset("acme/zbot", "shot.png", png(), &CancellationToken::new())
        .await
        .unwrap_err();
    assert!(err.to_string().contains("fine-grained tokens can't upload"), "{err}");
}
