use std::{process::Command, time::Instant};

use secrecy::SecretString;
use tokio_util::sync::CancellationToken;
use zis_github::{GithubClient, Host, http_client};
use zis_model::{AccountKind, HistoryWindow, ItemKind, Lens, QueryCtx, Scope, TokenStorage};
use zis_store::{NewAccount, Store};
use zis_sync::Engine;

fn token() -> String {
    if let Ok(t) = std::env::var("ZIS_TOKEN") {
        return t;
    }
    let out = Command::new("gh").args(["auth", "token"]).output().expect("run gh auth token");
    String::from_utf8(out.stdout).expect("utf8").trim().to_string()
}

fn ctx(lens: Lens, q: &str) -> QueryCtx {
    QueryCtx { scope: Scope::All, lens, q: q.to_string() }
}

#[tokio::main]
async fn main() {
    let dir = tempfile::tempdir().expect("temp dir");
    let store = Store::open(dir.path().join("zis.db")).expect("open store");
    let mut settings = store.get_settings().await.expect("settings");
    settings.closed_history = HistoryWindow::Off;
    store.save_settings(settings).await.expect("save settings");

    let http = http_client();
    let host = Host::new("github.com");
    let token = SecretString::from(token());
    let client = GithubClient::new(http.clone(), host.clone(), token.clone());
    let viewer = client.viewer(&CancellationToken::new()).await.expect("viewer");
    println!("viewer ok, scopes {:?}", viewer.scopes);
    let account = store
        .upsert_account(NewAccount {
            host: host.name.clone(),
            user_node_id: viewer.node_id,
            login: viewer.login.clone(),
            name: viewer.name,
            avatar_url: viewer.avatar_url,
            kind: AccountKind::Gh,
            scopes: viewer.scopes,
            secret_ref: "live-check".into(),
            storage: TokenStorage::File,
        })
        .await
        .expect("account");
    store.refresh_me().await.expect("me");

    let engine = Engine::new(store.clone(), http);
    engine.attach(account.id, &host.name, &viewer.login, token);

    let watch = {
        let engine = engine.clone();
        let store = store.clone();
        tokio::spawn(async move {
            let start = Instant::now();
            let mut last = String::new();
            loop {
                let s = engine.state();
                let rate = store
                    .accounts()
                    .await
                    .ok()
                    .and_then(|a| a.first().and_then(|a| a.rate.clone()))
                    .map(|r| r.remaining)
                    .unwrap_or(-1);
                let key = format!("{:?}", s.phase);
                if key != last {
                    println!(
                        "  {:>6.1}s  phase {:<10} done {}/{}  budget {}",
                        start.elapsed().as_secs_f32(),
                        key,
                        s.done,
                        s.total,
                        rate
                    );
                    last = key;
                }
                tokio::time::sleep(std::time::Duration::from_millis(250)).await;
            }
        })
    };
    let t = Instant::now();
    let first = engine.sweep(false).await;
    watch.abort();
    match first {
        Ok(r) => println!(
            "first sweep {:.1}s: repos checked {}, fetched {}, items touched {}, new comments {}, errors {}",
            t.elapsed().as_secs_f32(),
            r.repos_checked,
            r.repos_fetched,
            r.items_touched,
            r.new_comments,
            r.errors.len()
        ),
        Err(e) => println!("first sweep failed: {e:?}"),
    }
    if let Some(e) = engine.state().last.map(|l| l.errors).unwrap_or_default().first() {
        println!("first error: {}", e.message);
    }

    let watch = {
        let engine = engine.clone();
        tokio::spawn(async move {
            let start = Instant::now();
            let mut last = String::new();
            loop {
                let s = engine.state();
                let key = format!("{:?}", s.phase);
                if key != last {
                    println!("  quiet {:>6.1}s  phase {key}", start.elapsed().as_secs_f32());
                    last = key;
                }
                tokio::time::sleep(std::time::Duration::from_millis(100)).await;
            }
        })
    };
    let t = Instant::now();
    let quiet = engine.sweep(false).await;
    watch.abort();
    match quiet {
        Ok(r) => println!(
            "quiet sweep {:.1}s: repos checked {}, fetched {}, items touched {}",
            t.elapsed().as_secs_f32(),
            r.repos_checked,
            r.repos_fetched,
            r.items_touched
        ),
        Err(e) => println!("quiet sweep failed: {e:?}"),
    }

    let counts = store.counts(ctx(Lens::Inbox, ""), vec![]).await.expect("counts");
    let lens = |l: Lens| counts.lenses.iter().find(|c| c.lens == l).map(|c| c.count).unwrap_or(0);
    println!(
        "lenses: inbox {}, needs reply {}, mentioned {}, assigned {}, review {}, created {}, all {}",
        lens(Lens::Inbox),
        lens(Lens::NeedsReply),
        lens(Lens::Mentioned),
        lens(Lens::Assigned),
        lens(Lens::Review),
        lens(Lens::Created),
        lens(Lens::All)
    );
    let repos = store.repos().await.expect("repos");
    println!(
        "repos {}, with errors {}, open issues {}, open prs {}",
        repos.len(),
        repos.iter().filter(|r| r.error.is_some()).count(),
        repos.iter().map(|r| r.open_issues).sum::<i64>(),
        repos.iter().map(|r| r.open_prs).sum::<i64>()
    );
    if let Some(r) = repos.iter().find(|r| r.error.is_some()) {
        println!("a repo error: {}", r.error.as_deref().unwrap_or_default());
    }

    let page = store.list(ctx(Lens::All, "sort:comments"), 0, 40).await.expect("list");
    if let Some(item) = page.items.iter().find(|i| i.comment_count > 0) {
        let t = Instant::now();
        match engine.hydrate(item.id).await {
            Ok(d) => println!(
                "detail {:.1}s: {} comments (summary says {}), {} timeline events, {} reactions on body, body html {} chars",
                t.elapsed().as_secs_f32(),
                d.comments.len(),
                item.comment_count,
                d.timeline.len(),
                d.reactions.len(),
                d.body_html.len()
            ),
            Err(e) => println!("detail failed: {e:?}"),
        }
    }
    if let Some(pr) = page
        .items
        .iter()
        .chain(store.list(ctx(Lens::All, "is:pr"), 0, 5).await.expect("prs").items.iter())
        .find(|i| i.kind == ItemKind::Pr)
    {
        match engine.hydrate(pr.id).await {
            Ok(d) => println!(
                "pr detail: checks {}, mergeable {:?}, review requests {}",
                d.pr.as_ref().map(|p| p.checks.len()).unwrap_or(0),
                d.pr.as_ref().map(|p| p.mergeable),
                d.pr.as_ref().map(|p| p.review_requests.len()).unwrap_or(0)
            ),
            Err(e) => println!("pr detail failed: {e:?}"),
        }
        match engine.pr_files(pr.id, false).await {
            Ok(f) => println!(
                "pr files: {} files, {} with patches",
                f.len(),
                f.iter().filter(|x| x.patch.is_some()).count()
            ),
            Err(e) => println!("pr files failed: {e:?}"),
        }
    } else {
        println!("no pull requests to check");
    }
    let everything = store.list(ctx(Lens::All, "is:all"), 0, 500).await.expect("all");
    let authored = everything
        .items
        .iter()
        .filter(|i| i.author.as_ref().is_some_and(|a| a.login.eq_ignore_ascii_case(&viewer.login)))
        .count();
    let assigned = everything
        .items
        .iter()
        .filter(|i| i.assignees.iter().any(|a| a.login.eq_ignore_ascii_case(&viewer.login)))
        .count();
    let created = store.list(ctx(Lens::Created, "is:all"), 0, 500).await.expect("created").total;
    println!(
        "authored by viewer {authored} vs created lens {created}; assigned to viewer {assigned}; states open {} closed {}",
        everything.items.iter().filter(|i| i.state == zis_model::ItemState::Open).count(),
        everything.items.iter().filter(|i| i.state != zis_model::ItemState::Open).count()
    );
    let mut typed = 0;
    let mut checked = 0;
    for r in repos
        .iter()
        .filter(|r| !r.owner.eq_ignore_ascii_case(&viewer.login))
        .take(3)
        .chain(repos.iter().take(1))
    {
        match engine.issue_types(r.id).await {
            Ok(t) => {
                checked += 1;
                typed += usize::from(!t.is_empty());
            }
            Err(e) => println!("issue types failed: {e:?}"),
        }
    }
    println!("issue types: checked {checked} repos, {typed} with types");
    let search = store.list(ctx(Lens::All, "the"), 0, 5).await.expect("search");
    println!("full-text search for 'the': {} hits", search.total);
    if let Some(a) = store.accounts().await.expect("accounts").first() {
        println!("rate budget after: {:?}", a.rate.as_ref().map(|r| (r.remaining, r.limit)));
    }
}
