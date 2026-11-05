use zis_core::Store;
use zis_core::models::{
    Actor, Affiliation, IssueFilter, Label, Lens, RangeField, RangeFilter, RangeOp, SortKey, SweepEventKind,
    UnreadKind, Viewer,
};
use zis_core::store::{ApplyContext, IssueRecord, RepoRecord, iso_days_ago, now_iso};

fn repo(id: &str, owner: &str, name: &str) -> RepoRecord {
    RepoRecord {
        id: id.into(),
        owner: owner.into(),
        name: name.into(),
        full_name: format!("{owner}/{name}"),
        description: None,
        url: format!("https://github.com/{owner}/{name}"),
        is_private: false,
        is_archived: false,
        is_fork: false,
        has_issues: true,
        affiliation: Affiliation::Owner,
        viewer_permission: Some("ADMIN".into()),
        pushed_at: None,
        open_issue_count: 0,
    }
}

fn issue(id: &str, repo_id: &str, number: i64, author: &str, updated: &str) -> IssueRecord {
    IssueRecord {
        id: id.into(),
        repo_id: repo_id.into(),
        number,
        title: format!("Issue {number} crashes the renderer"),
        state: "OPEN".into(),
        state_reason: None,
        url: format!("https://github.com/x/y/issues/{number}"),
        author: Some(Actor { login: author.into(), avatar_url: String::new() }),
        created_at: updated.into(),
        updated_at: updated.into(),
        closed_at: None,
        body_text: "Steps to reproduce".into(),
        locked: false,
        milestone: None,
        comment_count: 0,
        reaction_count: 0,
        last_comment_author: None,
        last_comment_at: None,
        last_comment_text: String::new(),
        labels: vec![],
        assignees: vec![],
    }
}

fn setup() -> Store {
    let store = Store::open_in_memory().unwrap();
    store.set_viewer(&Viewer { login: "zed".into(), name: None, avatar_url: String::new() }).unwrap();
    store.upsert_repos(&[repo("R1", "zed", "app"), repo("R2", "acme", "lib")], true).unwrap();
    store
}

fn ctx<'a>(now: &'a str, cutoff: &'a str, import: bool) -> ApplyContext<'a> {
    ApplyContext { viewer: "zed", import, quiet: false, import_cutoff: cutoff, now }
}

#[test]
fn import_marks_old_issues_seen_and_recent_unread() {
    let store = setup();
    let now = now_iso();
    let cutoff = iso_days_ago(14);
    let old = iso_days_ago(60);
    let recent = iso_days_ago(1);
    let events = store
        .apply_issues(
            &[issue("I1", "R1", 1, "alice", &old), issue("I2", "R1", 2, "bob", &recent)],
            "zed/app",
            &ctx(&now, &cutoff, true),
        )
        .unwrap();
    assert!(events.is_empty());
    let inbox = store
        .list_issues(&IssueFilter { lens: Lens::Inbox, ..Default::default() }, "zed", 30, 50, 0)
        .unwrap();
    assert_eq!(inbox.total, 1);
    assert_eq!(inbox.items[0].id, "I2");
    assert_eq!(inbox.items[0].unread, UnreadKind::New);
}

#[test]
fn incremental_sweep_emits_events_and_tracks_comments() {
    let store = setup();
    let now = now_iso();
    let cutoff = iso_days_ago(14);
    let t0 = iso_days_ago(2);
    store.apply_issues(&[issue("I1", "R1", 1, "alice", &t0)], "zed/app", &ctx(&now, &cutoff, true)).unwrap();
    store.mark_read(&["I1".into()]).unwrap();

    let events = store
        .apply_issues(&[issue("I9", "R1", 9, "carol", &now)], "zed/app", &ctx(&now, &cutoff, false))
        .unwrap();
    assert_eq!(events.len(), 1);
    assert_eq!(events[0].kind, SweepEventKind::NewIssue);

    let mut updated = issue("I1", "R1", 1, "alice", &now);
    updated.comment_count = 2;
    updated.last_comment_author = Some("dave".into());
    updated.last_comment_text = "ping @zed please look".into();
    let events = store.apply_issues(&[updated], "zed/app", &ctx(&now, &cutoff, false)).unwrap();
    assert_eq!(events.len(), 1);
    assert_eq!(events[0].kind, SweepEventKind::NewComment);
    assert!(events[0].mentions_viewer);

    let one = store.get_issue("I1", "zed").unwrap();
    assert_eq!(one.unread, UnreadKind::Comments);
    assert_eq!(one.new_comments, 2);

    let mentioned = store
        .list_issues(&IssueFilter { lens: Lens::Mentioned, ..Default::default() }, "zed", 30, 50, 0)
        .unwrap();
    assert_eq!(mentioned.total, 1);
}

#[test]
fn viewer_activity_is_auto_read() {
    let store = setup();
    let now = now_iso();
    let cutoff = iso_days_ago(14);
    store
        .apply_issues(&[issue("I1", "R1", 1, "alice", &now)], "zed/app", &ctx(&now, &cutoff, false))
        .unwrap();
    let mut mine = issue("I1", "R1", 1, "alice", &now);
    mine.comment_count = 1;
    mine.last_comment_author = Some("ZED".into());
    let events = store.apply_issues(&[mine], "zed/app", &ctx(&now, &cutoff, false)).unwrap();
    assert!(events.is_empty());
    let summary = store.get_issue("I1", "zed").unwrap();
    assert_eq!(summary.unread, UnreadKind::None);
    assert!(!summary.needs_reply);
}

#[test]
fn filters_labels_repos_text_and_sorting() {
    let store = setup();
    let now = now_iso();
    let cutoff = iso_days_ago(14);
    let mut a = issue("I1", "R1", 1, "alice", &iso_days_ago(3));
    a.labels = vec![Label { id: "L1".into(), name: "bug".into(), color: "d73a4a".into(), description: None }];
    a.assignees = vec![Actor { login: "zed".into(), avatar_url: String::new() }];
    let mut b = issue("I2", "R2", 2, "bob", &iso_days_ago(1));
    b.title = "Docs typo in README".into();
    b.comment_count = 5;
    b.last_comment_author = Some("bob".into());
    store.apply_issues(&[a, b], "mixed", &ctx(&now, &cutoff, false)).unwrap();

    let by_label = store
        .list_issues(
            &IssueFilter { lens: Lens::Open, labels: vec!["BUG".into()], ..Default::default() },
            "zed",
            30,
            50,
            0,
        )
        .unwrap();
    assert_eq!(by_label.total, 1);

    let by_repo = store
        .list_issues(
            &IssueFilter { lens: Lens::Open, repos: vec!["lib".into()], ..Default::default() },
            "zed",
            30,
            50,
            0,
        )
        .unwrap();
    assert_eq!(by_repo.items[0].id, "I2");

    let by_text = store
        .list_issues(
            &IssueFilter { lens: Lens::All, text: Some("readm".into()), ..Default::default() },
            "zed",
            30,
            50,
            0,
        )
        .unwrap();
    assert_eq!(by_text.total, 1);
    assert_eq!(by_text.items[0].id, "I2");

    let by_number = store
        .list_issues(
            &IssueFilter { lens: Lens::All, text: Some("#1".into()), ..Default::default() },
            "zed",
            30,
            50,
            0,
        )
        .unwrap();
    assert_eq!(by_number.items[0].id, "I1");

    let assigned = store
        .list_issues(&IssueFilter { lens: Lens::Assigned, ..Default::default() }, "zed", 30, 50, 0)
        .unwrap();
    assert_eq!(assigned.total, 1);

    let unassigned = store
        .list_issues(
            &IssueFilter { lens: Lens::Open, no_assignee: true, ..Default::default() },
            "zed",
            30,
            50,
            0,
        )
        .unwrap();
    assert_eq!(unassigned.items[0].id, "I2");

    let sorted = store
        .list_issues(
            &IssueFilter { lens: Lens::Open, sort: SortKey::Comments, ..Default::default() },
            "zed",
            30,
            50,
            0,
        )
        .unwrap();
    assert_eq!(sorted.items[0].id, "I2");

    let facets = store.facets().unwrap();
    assert_eq!(facets.labels[0].value, "bug");
    assert_eq!(facets.labels[0].color.as_deref(), Some("d73a4a"));
}

#[test]
fn muted_repos_leave_inbox_but_stay_reachable() {
    let store = setup();
    let now = now_iso();
    let cutoff = iso_days_ago(14);
    store
        .apply_issues(&[issue("I1", "R2", 1, "alice", &now)], "acme/lib", &ctx(&now, &cutoff, false))
        .unwrap();
    store.set_repo_flags("R2", None, Some(true), None).unwrap();
    let inbox = store.list_issues(&IssueFilter::default(), "zed", 30, 50, 0).unwrap();
    assert_eq!(inbox.total, 0);
    let scoped = store
        .list_issues(&IssueFilter { repos: vec!["acme/lib".into()], ..Default::default() }, "zed", 30, 50, 0)
        .unwrap();
    assert_eq!(scoped.total, 1);
}

#[test]
fn snoozing_hides_and_waking_restores() {
    let store = setup();
    let now = now_iso();
    let cutoff = iso_days_ago(14);
    store
        .apply_issues(&[issue("I1", "R1", 1, "alice", &now)], "zed/app", &ctx(&now, &cutoff, false))
        .unwrap();
    store.mark_read(&["I1".into()]).unwrap();
    store.snooze(&["I1".into()], "2999-01-01T00:00:00Z").unwrap();
    let counts = store.lens_counts("zed", 30).unwrap();
    let get = |lens: Lens| counts.iter().find(|c| c.lens == lens).unwrap().count;
    assert_eq!(get(Lens::Open), 0);
    assert_eq!(get(Lens::Snoozed), 1);

    store.snooze(&["I1".into()], "2000-01-01T00:00:00Z").unwrap();
    let woke = store.wake_snoozes().unwrap();
    assert_eq!(woke, vec!["I1".to_string()]);
    assert_eq!(store.get_issue("I1", "zed").unwrap().unread, UnreadKind::New);
}

#[test]
fn full_sweep_closes_missing_and_overview_counts() {
    let store = setup();
    let now = now_iso();
    let cutoff = iso_days_ago(14);
    store
        .apply_issues(
            &[issue("I1", "R1", 1, "alice", &now), issue("I2", "R1", 2, "bob", &now)],
            "zed/app",
            &ctx(&now, &cutoff, false),
        )
        .unwrap();
    let closed = store.close_missing_open("R1", &["I1".to_string()]).unwrap();
    assert_eq!(closed, 1);
    assert_eq!(store.get_issue("I2", "zed").unwrap().state, "CLOSED");

    let overview = store.overview("zed", 30).unwrap();
    assert_eq!(overview.total_open, 1);
    assert_eq!(overview.needs_reply, 1);
    assert_eq!(overview.top_repos.len(), 1);
    assert_eq!(overview.oldest_unanswered.len(), 1);

    let repos = store.list_repos().unwrap();
    let app = repos.iter().find(|r| r.id == "R1").unwrap();
    assert_eq!(app.cached_open, 1);
}

#[test]
fn switching_accounts_resets_cache() {
    let store = setup();
    let now = now_iso();
    let cutoff = iso_days_ago(14);
    store
        .apply_issues(&[issue("I1", "R1", 1, "alice", &now)], "zed/app", &ctx(&now, &cutoff, false))
        .unwrap();
    store.set_viewer(&Viewer { login: "other".into(), name: None, avatar_url: String::new() }).unwrap();
    assert!(store.list_repos().unwrap().is_empty());
}

#[test]
fn saved_views_and_settings_roundtrip() {
    let store = setup();
    let view = store.save_view(None, "Bugs", "label:bug is:open", "bug").unwrap();
    let renamed = store.save_view(Some(view.id), "Hot bugs", "label:bug", "flame").unwrap();
    assert_eq!(renamed.name, "Hot bugs");
    assert_eq!(store.saved_views().unwrap().len(), 1);
    store.delete_view(view.id).unwrap();
    assert!(store.saved_views().unwrap().is_empty());

    let mut settings = store.settings().unwrap();
    assert_eq!(settings.sweep_interval_min, 5);
    settings.sweep_interval_min = 10;
    store.set_settings(&settings).unwrap();
    assert_eq!(store.settings().unwrap().sweep_interval_min, 10);
}

#[test]
fn exclusion_needs_reply_and_no_comment_filters() {
    let store = setup();
    let now = now_iso();
    let cutoff = iso_days_ago(14);
    let mut mine = issue("I1", "R1", 1, "alice", &now);
    mine.assignees = vec![Actor { login: "zed".into(), avatar_url: String::new() }];
    let mut answered = issue("I2", "R1", 2, "bob", &now);
    answered.comment_count = 3;
    answered.last_comment_author = Some("zed".into());
    let own = issue("I3", "R1", 3, "zed", &now);
    store.apply_issues(&[mine, answered, own], "zed/app", &ctx(&now, &cutoff, false)).unwrap();
    let ids = |f: IssueFilter| {
        let mut v: Vec<String> =
            store.list_issues(&f, "zed", 30, 50, 0).unwrap().items.into_iter().map(|i| i.id).collect();
        v.sort();
        v
    };
    let open = || IssueFilter { lens: Lens::Open, ..Default::default() };
    assert_eq!(ids(IssueFilter { exclude_assignees: vec!["@me".into()], ..open() }), vec!["I2", "I3"]);
    assert_eq!(ids(IssueFilter { exclude_authors: vec!["@me".into()], ..open() }), vec!["I1", "I2"]);
    assert_eq!(ids(IssueFilter { needs_reply: true, ..open() }), vec!["I1"]);
    assert_eq!(ids(IssueFilter { no_comments: true, ..open() }), vec!["I1", "I3"]);
}

#[test]
fn local_patches_update_filters_and_state() {
    let store = setup();
    let now = now_iso();
    let cutoff = iso_days_ago(14);
    store
        .apply_issues(&[issue("I1", "R1", 1, "alice", &now)], "zed/app", &ctx(&now, &cutoff, false))
        .unwrap();
    store.add_assignee_local("I1", &Actor { login: "zed".into(), avatar_url: String::new() }).unwrap();
    store
        .add_label_local(
            "I1",
            &Label { id: "L9".into(), name: "triaged".into(), color: "00ff00".into(), description: None },
        )
        .unwrap();
    let summary = store.get_issue("I1", "zed").unwrap();
    assert_eq!(summary.assignees.len(), 1);
    assert_eq!(summary.labels[0].name, "triaged");
    let assigned = store
        .list_issues(&IssueFilter { lens: Lens::Assigned, ..Default::default() }, "zed", 30, 50, 0)
        .unwrap();
    assert_eq!(assigned.total, 1);
    store.set_state_local("I1", "CLOSED", Some("NOT_PLANNED")).unwrap();
    let closed = store.get_issue("I1", "zed").unwrap();
    assert_eq!(closed.state, "CLOSED");
    assert_eq!(closed.state_reason.as_deref(), Some("NOT_PLANNED"));
}

fn closed(id: &str, repo: &str, number: i64, author: &str, updated: &str, reason: &str) -> IssueRecord {
    let mut rec = issue(id, repo, number, author, updated);
    rec.state = "CLOSED".into();
    rec.state_reason = Some(reason.into());
    rec.closed_at = Some(updated.into());
    rec
}

fn ids(store: &Store, f: IssueFilter) -> Vec<String> {
    let mut v: Vec<String> =
        store.list_issues(&f, "zed", 30, 500, 0).unwrap().items.into_iter().map(|i| i.id).collect();
    v.sort();
    v
}

#[test]
fn state_override_beats_lens_defaults() {
    let store = setup();
    let now = now_iso();
    let cutoff = iso_days_ago(14);
    let mut open = issue("I1", "R1", 1, "alice", &now);
    open.assignees = vec![Actor { login: "zed".into(), avatar_url: String::new() }];
    let mut done = closed("I2", "R1", 2, "bob", &now, "COMPLETED");
    done.assignees = vec![Actor { login: "zed".into(), avatar_url: String::new() }];
    store.apply_issues(&[open, done], "zed/app", &ctx(&now, &cutoff, false)).unwrap();

    let assigned = || IssueFilter { lens: Lens::Assigned, ..Default::default() };
    assert_eq!(ids(&store, assigned()), vec!["I1"]);
    assert_eq!(ids(&store, IssueFilter { state: Some("closed".into()), ..assigned() }), vec!["I2"]);
    assert_eq!(ids(&store, IssueFilter { state: Some("all".into()), ..assigned() }), vec!["I1", "I2"]);
    assert_eq!(
        ids(&store, IssueFilter { lens: Lens::Open, state: Some("any".into()), ..Default::default() }),
        vec!["I1", "I2"]
    );
    assert_eq!(
        ids(&store, IssueFilter { lens: Lens::Inbox, state: Some("closed".into()), ..Default::default() }),
        vec!["I2"]
    );
    assert_eq!(ids(&store, IssueFilter { lens: Lens::Inbox, ..Default::default() }), vec!["I1", "I2"]);

    let counts = store.lens_counts("zed", 30).unwrap();
    let get = |lens: Lens| counts.iter().find(|c| c.lens == lens).unwrap().count;
    assert_eq!(get(Lens::Open), 1);
    assert_eq!(get(Lens::Closed), 1);
    assert_eq!(get(Lens::All), 2);
}

#[test]
fn ranges_reasons_milestones_and_exclusions() {
    let store = setup();
    let now = now_iso();
    let cutoff = iso_days_ago(14);
    let mut fresh = issue("I1", "R1", 1, "alice", &now);
    fresh.comment_count = 8;
    fresh.reaction_count = 4;
    fresh.milestone = Some("v2.0".into());
    let old = issue("I2", "R2", 2, "bob", &iso_days_ago(90));
    let dup = closed("I3", "R1", 3, "carol", &iso_days_ago(2), "DUPLICATE");
    let wont = closed("I4", "R2", 4, "dave", &iso_days_ago(40), "NOT_PLANNED");
    store.apply_issues(&[fresh, old, dup, wont], "mixed", &ctx(&now, &cutoff, false)).unwrap();

    let all = || IssueFilter { lens: Lens::All, ..Default::default() };
    let range = |field, op, value| RangeFilter { field, op, value };
    assert_eq!(
        ids(&store, IssueFilter { ranges: vec![range(RangeField::Updated, RangeOp::Lt, 7)], ..all() }),
        vec!["I1", "I3"]
    );
    assert_eq!(
        ids(&store, IssueFilter { ranges: vec![range(RangeField::Updated, RangeOp::Gt, 30)], ..all() }),
        vec!["I2", "I4"]
    );
    assert_eq!(
        ids(&store, IssueFilter { ranges: vec![range(RangeField::Closed, RangeOp::Lt, 7)], ..all() }),
        vec!["I3"]
    );
    assert_eq!(
        ids(&store, IssueFilter { ranges: vec![range(RangeField::Comments, RangeOp::Gt, 5)], ..all() }),
        vec!["I1"]
    );
    assert_eq!(
        ids(&store, IssueFilter { ranges: vec![range(RangeField::Reactions, RangeOp::Gt, 2)], ..all() }),
        vec!["I1"]
    );
    assert_eq!(ids(&store, IssueFilter { reasons: vec!["not-planned".into()], ..all() }), vec!["I4"]);
    assert_eq!(
        ids(&store, IssueFilter { reasons: vec!["duplicate".into(), "completed".into()], ..all() }),
        vec!["I3"]
    );
    assert_eq!(ids(&store, IssueFilter { milestones: vec!["V2.0".into()], ..all() }), vec!["I1"]);
    assert_eq!(ids(&store, IssueFilter { no_milestone: true, ..all() }), vec!["I2", "I3", "I4"]);
    assert_eq!(ids(&store, IssueFilter { exclude_repos: vec!["lib".into()], ..all() }), vec!["I1", "I3"]);
    assert_eq!(ids(&store, IssueFilter { exclude_owners: vec!["zed".into()], ..all() }), vec!["I2", "I4"]);

    let closed_first = store
        .list_issues(&IssueFilter { sort: SortKey::Closed, ..all() }, "zed", 30, 10, 0)
        .unwrap()
        .items
        .into_iter()
        .map(|i| i.id)
        .collect::<Vec<_>>();
    assert_eq!(&closed_first[..2], &["I3".to_string(), "I4".to_string()]);
    let stalest =
        store.list_issues(&IssueFilter { sort: SortKey::LeastUpdated, ..all() }, "zed", 30, 1, 0).unwrap();
    assert_eq!(stalest.items[0].id, "I2");

    let facets = store.facets().unwrap();
    assert_eq!(facets.milestones[0].value, "v2.0");
    let overview = store.overview("zed", 30).unwrap();
    assert_eq!(overview.total_closed, 2);
    assert_eq!(overview.closed_recent, 1);
    let repos = store.list_repos().unwrap();
    assert_eq!(repos.iter().find(|r| r.id == "R2").unwrap().cached_closed, 1);
}

#[test]
fn mentions_stick_after_later_comments() {
    let store = setup();
    let now = now_iso();
    let cutoff = iso_days_ago(14);
    let mut first = issue("I1", "R1", 1, "alice", &now);
    first.comment_count = 1;
    first.last_comment_author = Some("bob".into());
    first.last_comment_text = "hey @zed can you look".into();
    store.apply_issues(&[first.clone()], "zed/app", &ctx(&now, &cutoff, false)).unwrap();
    let mut later = first;
    later.comment_count = 2;
    later.last_comment_author = Some("carol".into());
    later.last_comment_text = "same here".into();
    store.apply_issues(&[later], "zed/app", &ctx(&now, &cutoff, false)).unwrap();
    assert_eq!(ids(&store, IssueFilter { lens: Lens::Mentioned, ..Default::default() }), vec!["I1"]);
}

#[test]
fn quiet_apply_stores_history_as_read_without_events() {
    let store = setup();
    let now = now_iso();
    let cutoff = iso_days_ago(14);
    let quiet = ApplyContext { viewer: "zed", import: false, quiet: true, import_cutoff: &cutoff, now: &now };
    let events =
        store.apply_issues(&[closed("I1", "R1", 1, "alice", &now, "COMPLETED")], "zed/app", &quiet).unwrap();
    assert!(events.is_empty());
    assert_eq!(store.get_issue("I1", "zed").unwrap().unread, UnreadKind::None);
}
