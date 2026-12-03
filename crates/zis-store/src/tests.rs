use zis_model::{
    AccountKind, Action, Actor, Affiliation, ChangeKind, CloseReason, IssueTypeRef, ItemKind, ItemState,
    Lens, QueryCtx, Scope, TokenStorage, UndoOutcome, UnreadKind,
    remote::{RemoteComment, RemoteItem, RemoteLabel, RemoteRepo},
};

use crate::*;

fn actor(login: &str) -> Actor {
    Actor { login: login.into(), avatar_url: String::new() }
}

fn remote_repo(name: &str) -> RemoteRepo {
    RemoteRepo {
        node_id: format!("R_{name}"),
        owner: "acme".into(),
        name: name.into(),
        description: None,
        is_private: false,
        is_archived: false,
        is_fork: false,
        has_issues: true,
        pushed_at: Some(1),
        viewer_permission: Some(zis_model::Permission::Admin),
    }
}

fn item(number: i64, updated: i64) -> RemoteItem {
    RemoteItem {
        node_id: format!("I_{number}"),
        kind: ItemKind::Issue,
        number,
        url: String::new(),
        title: format!("Crash when loading cog {number}"),
        body: "Steps to reproduce the crash".into(),
        body_html: None,
        state: ItemState::Open,
        state_reason: None,
        author: Some(actor("stranger")),
        author_association: None,
        created_at: updated - 1000,
        updated_at: updated,
        closed_at: None,
        locked: false,
        milestone: None,
        issue_type: None,
        parent: None,
        sub_total: 0,
        sub_completed: 0,
        comment_count: 0,
        reaction_count: 0,
        labels: vec![RemoteLabel {
            node_id: Some("L1".into()),
            name: "bug".into(),
            color: "d73a4a".into(),
            description: None,
        }],
        assignees: Vec::new(),
        last_comments: Vec::new(),
        viewer_can_update: true,
        viewer_did_author: false,
        pr: None,
    }
}

async fn setup() -> (tempfile::TempDir, Store, i64, i64) {
    let dir = tempfile::tempdir().unwrap();
    let store = Store::open(dir.path().join("zis.db")).unwrap();
    let account = store
        .upsert_account(NewAccount {
            host: "github.com".into(),
            user_node_id: "U_me".into(),
            login: "me".into(),
            name: None,
            avatar_url: String::new(),
            kind: AccountKind::Pat,
            scopes: vec![],
            secret_ref: "acct:1".into(),
            storage: TokenStorage::File,
        })
        .await
        .unwrap();
    store
        .apply_discovery(
            account.id,
            0,
            "github.com".into(),
            vec![(remote_repo("zbot"), Affiliation::Owner)],
            true,
            false,
        )
        .await
        .unwrap();
    let repo = store.repo_by_name("github.com".into(), "acme".into(), "zbot".into()).await.unwrap().unwrap();
    (dir, store, account.id, repo)
}

#[tokio::test]
async fn import_marks_old_items_read_and_new_ones_unread() {
    let (_d, store, account, repo) = setup().await;
    let now = now_ms();
    let items = vec![item(1, now - 30 * 86_400_000), item(2, now - 1000)];
    store
        .apply_items(account, 0, repo, items, ApplyMode::Import { cutoff: now - 14 * 86_400_000 })
        .await
        .unwrap();

    let inbox = store.list(QueryCtx::new(Scope::All, Lens::Inbox, ""), 0, 50).await.unwrap();
    assert_eq!(inbox.total, 1);
    assert_eq!(inbox.items[0].number, 2);
    assert_eq!(inbox.items[0].unread, UnreadKind::New);
    assert_eq!(inbox.items[0].labels[0].name, "bug");
}

#[tokio::test]
async fn new_comments_emit_changes_and_unread() {
    let (_d, store, account, repo) = setup().await;
    let now = now_ms();
    store
        .apply_items(account, 0, repo, vec![item(5, now - 5000)], ApplyMode::Import { cutoff: now })
        .await
        .unwrap();
    let mut rx = store.subscribe();
    let mut updated = item(5, now);
    updated.comment_count = 1;
    updated.last_comments = vec![RemoteComment {
        node_id: "C1".into(),
        url: String::new(),
        author: Some(actor("helper")),
        author_association: None,
        body: "Hey @me, can you look?".into(),
        body_html: None,
        created_at: now,
        updated_at: now,
        edited: false,
        minimized: None,
        viewer_can_update: false,
        viewer_can_delete: false,
        viewer_did_author: false,
        reactions: None,
    }];
    let report = store.apply_items(account, 0, repo, vec![updated], ApplyMode::Incremental).await.unwrap();
    assert_eq!(report.new_comments, 1);
    let set = rx.recv().await.unwrap();
    assert!(set.changes.iter().any(|c| c.kind == ChangeKind::NewComment && c.mentions_me));

    let mentioned = store.list(QueryCtx::new(Scope::All, Lens::Mentioned, ""), 0, 10).await.unwrap();
    assert_eq!(mentioned.total, 1);
    let found = store.list(QueryCtx::new(Scope::All, Lens::All, "look"), 0, 10).await.unwrap();
    assert_eq!(found.total, 1, "comment text is searchable");

    let detail = store.detail(found.items[0].id).await.unwrap();
    assert!(detail.synced_at.is_none(), "the full detail hasn't been fetched");
    assert_eq!(detail.body_html.trim(), "<p>Steps to reproduce the crash</p>");
    assert_eq!(detail.comments[0].body_html.trim(), "<p>Hey @me, can you look?</p>");
}

#[tokio::test]
async fn counts_and_filters_agree() {
    let (_d, store, account, repo) = setup().await;
    let now = now_ms();
    let mut closed = item(3, now - 2000);
    closed.state = ItemState::Closed;
    closed.labels.clear();
    store
        .apply_items(
            account,
            0,
            repo,
            vec![item(1, now - 1000), item(2, now - 1500), closed],
            ApplyMode::Incremental,
        )
        .await
        .unwrap();
    let ctx = QueryCtx::new(Scope::All, Lens::Open, "label:bug");
    let counts = store
        .counts(ctx.clone(), vec![zis_model::ChipSpec { key: "nolabel".into(), q: "no:label".into() }])
        .await
        .unwrap();
    assert_eq!(counts.total, 2);
    assert_eq!(counts.states.all, 2);
    assert_eq!(counts.chips[0].count, 0);
    let all = store.list(QueryCtx::new(Scope::All, Lens::All, "is:closed"), 0, 10).await.unwrap();
    assert_eq!(all.total, 1);
}

#[tokio::test]
async fn local_actions_undo_cleanly() {
    let (_d, store, account, repo) = setup().await;
    let now = now_ms();
    store.apply_items(account, 0, repo, vec![item(7, now)], ApplyMode::Incremental).await.unwrap();
    let id = store.list(QueryCtx::new(Scope::All, Lens::Inbox, ""), 0, 1).await.unwrap().items[0].id;

    let receipt = store
        .submit(Submit { action: Action::MarkRead { ids: vec![id] }, account: None, undo_ms: 5000 })
        .await
        .unwrap();
    assert_eq!(store.inbox_count().await.unwrap(), 0);
    let (outcome, _) = store.undo(receipt.token.unwrap()).await.unwrap();
    assert_eq!(outcome, UndoOutcome::Undone);
    assert_eq!(store.inbox_count().await.unwrap(), 1);
}

#[tokio::test]
async fn remote_actions_apply_optimistically_and_revert_on_failure() {
    let (_d, store, account, repo) = setup().await;
    store.apply_items(account, 0, repo, vec![item(9, now_ms())], ApplyMode::Incremental).await.unwrap();
    let id = store.list(QueryCtx::new(Scope::All, Lens::Open, ""), 0, 1).await.unwrap().items[0].id;

    let receipt = store
        .submit(Submit {
            action: Action::Close { ids: vec![id], reason: CloseReason::NotPlanned },
            account: Some(account),
            undo_ms: 0,
        })
        .await
        .unwrap();
    let summary = store.summaries(vec![id]).await.unwrap().pop().unwrap();
    assert_eq!(summary.state, ItemState::Closed);

    let due = store.due_ops(10).await.unwrap();
    assert_eq!(due.len(), 1);
    store.finish_op(receipt.ops[0].clone(), false, Some("forbidden".into())).await.unwrap();
    let summary = store.summaries(vec![id]).await.unwrap().pop().unwrap();
    assert_eq!(summary.state, ItemState::Open);
}

#[tokio::test]
async fn issue_type_sets_and_undoes() {
    let (_d, store, account, repo) = setup().await;
    store.apply_items(account, 0, repo, vec![item(11, now_ms())], ApplyMode::Incremental).await.unwrap();
    let id = store.list(QueryCtx::new(Scope::All, Lens::Open, ""), 0, 1).await.unwrap().items[0].id;
    let feature = IssueTypeRef {
        id: "IT_feature".into(),
        name: "Feature".into(),
        color: Some("BLUE".into()),
        description: None,
    };

    let receipt = store
        .submit(Submit {
            action: Action::SetIssueType { ids: vec![id], issue_type: Some(feature) },
            account: Some(account),
            undo_ms: 5000,
        })
        .await
        .unwrap();
    let summary = store.summaries(vec![id]).await.unwrap().pop().unwrap();
    assert_eq!(summary.issue_type.map(|t| t.name).as_deref(), Some("Feature"));

    let (outcome, _) = store.undo(receipt.token.unwrap()).await.unwrap();
    assert_eq!(outcome, UndoOutcome::Undone);
    let summary = store.summaries(vec![id]).await.unwrap().pop().unwrap();
    assert!(summary.issue_type.is_none());
}

#[tokio::test]
async fn stale_epoch_writes_are_rejected() {
    let (_d, store, account, repo) = setup().await;
    let epoch = store.epoch(account);
    store.bump_epoch(account);
    let err = store.apply_items(account, epoch, repo, vec![item(1, now_ms())], ApplyMode::Incremental).await;
    assert!(matches!(err, Err(StoreError::StaleEpoch)));
}

#[tokio::test]
async fn rule_dry_run_reports_matches() {
    let (_d, store, account, repo) = setup().await;
    store
        .apply_items(account, 0, repo, vec![item(1, now_ms()), item(2, now_ms())], ApplyMode::Incremental)
        .await
        .unwrap();
    let rule = zis_model::Rule {
        id: String::new(),
        name: "Bugs".into(),
        enabled: true,
        scope: Scope::All,
        query: "label:bug".into(),
        trigger: zis_model::RuleTrigger::NewItem,
        actions: vec![zis_model::RuleAction::Notify],
        fire_count: 0,
        last_fired_at: None,
        position: 0,
    };
    let dry = store.rule_dry_run(rule.clone()).await.unwrap();
    assert_eq!(dry.count, 2);
    let saved = store.save_rule(rule).await.unwrap();
    let ids: Vec<i64> = dry.sample.iter().map(|s| s.id).collect();
    let matches = store.rule_matches(saved.clone(), ids.clone()).await.unwrap();
    assert_eq!(matches.len(), 2);
    store.record_rule_runs(saved.id.clone(), matches, saved.actions.clone()).await.unwrap();
    assert!(store.rule_matches(saved, ids).await.unwrap().is_empty(), "rules fire once per item version");
}

#[test]
fn markdown_to_text_keeps_words_and_drops_markup() {
    let cases = [
        ("<html><body> Transaction | Card Balance </body></html>", "Transaction | Card Balance"),
        (
            "Before <img width=\"2306\" height=\"1407\" alt=\"Screenshot\" src=\"https://x/a.png\"> after",
            "Before after",
        ),
        (
            "![Screenshot 2026-12-02 133132](https://x/s.png)\n\nThe status bar overlaps",
            "The status bar overlaps",
        ),
        ("See [the docs](https://x.dev) and `cargo test`", "See the docs and cargo test"),
        ("<!-- zis:reply-to:IC_1 -->\n> quoted line\n\nmy reply", "quoted line my reply"),
        (
            "- [x] Checked the docs\n- [ ] Tried the latest release",
            "Checked the docs Tried the latest release",
        ),
        ("```\nerror: handler dropped\n```", "error: handler dropped"),
        ("<details><summary>Logs</summary>\n\nstack trace\n\n</details>", "Logs stack trace"),
        ("a &lt; b &amp;&amp; c", "a < b && c"),
        ("unclosed <aé", "unclosed <aé"),
        ("<div>\nunclosed <aé", "unclosed"),
        ("<script>alert(1)</script>visible", "visible"),
    ];
    for (md, want) in cases {
        assert_eq!(markdown_to_text(md), want, "for {md:?}");
    }
}

async fn two_repos() -> (tempfile::TempDir, Store, i64, i64, i64) {
    let (dir, store, account, zbot) = setup().await;
    store
        .apply_discovery(
            account,
            0,
            "github.com".into(),
            vec![(remote_repo("zbot"), Affiliation::Owner), (remote_repo("lumen"), Affiliation::Owner)],
            true,
            false,
        )
        .await
        .unwrap();
    let lumen =
        store.repo_by_name("github.com".into(), "acme".into(), "lumen".into()).await.unwrap().unwrap();
    (dir, store, account, zbot, lumen)
}

fn recipe(group: zis_model::GroupBy, group_order: Vec<zis_model::GroupRule>) -> zis_model::Recipe {
    zis_model::Recipe {
        id: 0,
        name: "test".into(),
        group,
        group_order,
        item_order: vec![zis_model::ItemRule::Manual, zis_model::ItemRule::Oldest],
        scope: Scope::All,
        who: zis_model::Who::Anyone,
        q: String::new(),
    }
}

fn numbers(q: &zis_model::Queue) -> Vec<Vec<i64>> {
    q.groups.iter().map(|g| g.items.iter().map(|i| i.number).collect()).collect()
}

#[tokio::test]
async fn queue_keeps_a_repos_issues_together_and_orders_groups() {
    use zis_model::{GroupBy, GroupRule};
    let (_d, store, account, zbot, lumen) = two_repos().await;
    let t = now_ms() - 10 * 86_400_000;
    store
        .apply_items(account, 0, zbot, vec![item(1, t + 1000), item(2, t + 3000)], ApplyMode::Incremental)
        .await
        .unwrap();
    store
        .apply_items(
            account,
            0,
            lumen,
            vec![item(10, t + 2000), item(11, t + 4000), item(12, t + 5000)],
            ApplyMode::Incremental,
        )
        .await
        .unwrap();

    let biggest = store.queue(recipe(GroupBy::Repo, vec![GroupRule::MostOpen])).await.unwrap();
    assert_eq!(biggest.total, 5);
    assert_eq!(numbers(&biggest), vec![vec![10, 11, 12], vec![1, 2]]);
    assert_eq!(biggest.groups[0].title, "acme/lumen");
    assert_eq!(biggest.groups[0].count, 3);

    let oldest = store.queue(recipe(GroupBy::Repo, vec![GroupRule::OldestIssue])).await.unwrap();
    assert_eq!(numbers(&oldest), vec![vec![1, 2], vec![10, 11, 12]]);

    let flat = store.queue(recipe(GroupBy::None, vec![])).await.unwrap();
    assert_eq!(numbers(&flat), vec![vec![1, 10, 2, 11, 12]]);

    let ids = |q: &zis_model::Queue, n: i64| {
        q.groups.iter().flat_map(|g| g.items.iter()).find(|i| i.number == n).unwrap().id
    };
    let order = vec![ids(&biggest, 12), ids(&biggest, 10)];
    store
        .submit(Submit { action: Action::PlanRank { ids: order }, account: None, undo_ms: 0 })
        .await
        .unwrap();
    let ranked = store.queue(recipe(GroupBy::Repo, vec![GroupRule::MostOpen])).await.unwrap();
    assert_eq!(numbers(&ranked), vec![vec![12, 10, 11], vec![1, 2]]);
}

#[tokio::test]
async fn planning_hides_until_the_day_and_undoes() {
    let (_d, store, account, repo) = setup().await;
    store.apply_items(account, 0, repo, vec![item(7, now_ms())], ApplyMode::Incremental).await.unwrap();
    let id = store.list(QueryCtx::new(Scope::All, Lens::Inbox, ""), 0, 1).await.unwrap().items[0].id;
    let tomorrow = add_days(&local_day(now_ms()), 1);

    let receipt = store
        .submit(Submit {
            action: Action::PlanDay { ids: vec![id], day: Some(tomorrow.clone()), hide: true },
            account: None,
            undo_ms: 5000,
        })
        .await
        .unwrap();
    let s = store.summaries(vec![id]).await.unwrap().pop().unwrap();
    let plan = s.plan.expect("planned");
    assert_eq!(plan.day.as_deref(), Some(tomorrow.as_str()));
    assert!(plan.hide);
    assert_eq!(s.snoozed_until, day_at_ms(&tomorrow, 0));
    assert_eq!(store.inbox_count().await.unwrap(), 0);
    let total = |q: &'static str| {
        let store = store.clone();
        async move { store.list(QueryCtx::new(Scope::All, Lens::All, q), 0, 10).await.unwrap().total }
    };
    assert_eq!(total("planned:week").await, 1);
    assert_eq!(total("planned:today").await, 0);
    assert_eq!(total("no:plan").await, 0);

    let (outcome, _) = store.undo(receipt.token.unwrap()).await.unwrap();
    assert_eq!(outcome, UndoOutcome::Undone);
    let s = store.summaries(vec![id]).await.unwrap().pop().unwrap();
    assert!(s.plan.is_none());
    assert!(s.snoozed_until.is_none());
    assert_eq!(store.inbox_count().await.unwrap(), 1);
    assert_eq!(total("no:plan").await, 1);
}

#[tokio::test]
async fn today_lens_notes_and_reminders() {
    let (_d, store, account, repo) = setup().await;
    store.apply_items(account, 0, repo, vec![item(8, now_ms())], ApplyMode::Incremental).await.unwrap();
    let id = store.list(QueryCtx::new(Scope::All, Lens::All, ""), 0, 1).await.unwrap().items[0].id;
    let today = local_day(now_ms());
    store
        .submit(Submit {
            action: Action::PlanDay { ids: vec![id], day: Some(today), hide: false },
            account: None,
            undo_ms: 0,
        })
        .await
        .unwrap();
    assert_eq!(store.list(QueryCtx::new(Scope::All, Lens::Today, ""), 0, 10).await.unwrap().total, 1);
    assert_eq!(
        store.list(QueryCtx::new(Scope::All, Lens::All, "planned:today"), 0, 10).await.unwrap().total,
        1
    );
    assert_eq!(
        store.list(QueryCtx::new(Scope::All, Lens::All, "planned:overdue"), 0, 10).await.unwrap().total,
        0
    );
    assert_eq!(store.planned_today().await.unwrap().len(), 1);

    store.set_note(id, "Check the retry flag in the cache layer".into()).await.unwrap();
    assert_eq!(store.detail(id).await.unwrap().note, "Check the retry flag in the cache layer");
    assert!(store.summaries(vec![id]).await.unwrap()[0].plan.as_ref().unwrap().has_note);
    assert_eq!(store.list(QueryCtx::new(Scope::All, Lens::All, "has:note"), 0, 10).await.unwrap().total, 1);
    assert_eq!(store.list(QueryCtx::new(Scope::All, Lens::All, "retry flag"), 0, 10).await.unwrap().total, 1);

    let now = now_ms();
    store
        .submit(Submit {
            action: Action::PlanRemind { ids: vec![id], at: Some(now - 1000) },
            account: None,
            undo_ms: 0,
        })
        .await
        .unwrap();
    assert_eq!(store.take_due_reminders(now).await.unwrap().len(), 1);
    assert!(store.take_due_reminders(now).await.unwrap().is_empty());
}

#[test]
fn auto_plan_fills_workdays_up_to_the_limit() {
    let order = [1, 2, 3, 4, 5];
    let none = std::collections::HashMap::new();
    let days = |entries: Vec<zis_model::PlanEntry>| {
        entries.into_iter().map(|e| (e.item_id, e.day)).collect::<Vec<_>>()
    };
    let plan = distribute(&order, &none, "2026-12-04", 2, &[1, 2, 3, 4, 5], 14);
    assert_eq!(
        days(plan),
        vec![
            (1, "2026-12-04".into()),
            (2, "2026-12-04".into()),
            (3, "2026-12-07".into()),
            (4, "2026-12-07".into()),
            (5, "2026-12-08".into()),
        ]
    );
    let busy: std::collections::HashMap<String, i64> = [("2026-12-04".to_string(), 2)].into();
    let plan = distribute(&order[..1], &busy, "2026-12-04", 2, &[1, 2, 3, 4, 5, 6, 7], 14);
    assert_eq!(days(plan), vec![(1, "2026-12-05".into())]);
}

#[test]
fn label_priority_reads_common_names() {
    let l = |n: &str| zis_model::Label { name: n.into(), color: String::new(), description: None };
    assert_eq!(label_priority(&[l("bug"), l("P1")]), 1);
    assert_eq!(label_priority(&[l("priority: critical")]), 0);
    assert_eq!(label_priority(&[l("Priority/Low")]), 3);
    assert_eq!(label_priority(&[l("enhancement")]), 5);
}

#[tokio::test]
async fn reset_all_leaves_a_fresh_install() {
    let (_d, store, account, repo) = setup().await;
    store.apply_items(account, 0, repo, vec![item(9, now_ms())], ApplyMode::Incremental).await.unwrap();
    let id = store.list(QueryCtx::new(Scope::All, Lens::All, ""), 0, 1).await.unwrap().items[0].id;
    store.set_note(id, "remember this".into()).await.unwrap();
    let mut s = store.get_settings().await.unwrap();
    s.plan_daily_limit = 9;
    store.save_settings(s).await.unwrap();

    store.reset_all().await.unwrap();

    assert!(store.accounts().await.unwrap().is_empty());
    assert!(store.repos().await.unwrap().is_empty());
    assert_eq!(store.list(QueryCtx::new(Scope::All, Lens::All, ""), 0, 10).await.unwrap().total, 0);
    assert_eq!(store.list(QueryCtx::new(Scope::All, Lens::All, "remember"), 0, 10).await.unwrap().total, 0);
    assert_eq!(store.get_settings().await.unwrap().plan_daily_limit, 4);
    assert_eq!(store.settings().plan_daily_limit, 4);
    assert_eq!(store.recipes().await.unwrap().len(), 4, "default orders come back after a reset");
}
