<div align="center">

<img src="public/zis.svg" width="96" alt="ZIssueSweep logo" />

# ZIssueSweep

**Every issue. Every repo. One sweep.**

A desktop inbox for GitHub issues across every repository you own, maintain or contribute to.
Read, reply, react, label and assign without opening a single repo page.

Linux · Windows — built with Tauri 2, Rust, React and TypeScript.

</div>

![Inbox with an open issue](docs/screenshots/inbox.jpg)

## Why

GitHub only tells you about new issues by email. The home feed does not show them, and checking 200 repositories by hand every day is not a plan. ZIssueSweep sweeps all of them in the background with a handful of batched GraphQL requests, keeps a local cache, and shows you exactly what is new since you last looked.

## Features

**Sweeping**
- Finds every repo you own, every org repo you are a member of, every repo you collaborate on, and (optionally) every repo you contributed to. Add any other repo by `owner/name`.
- Batched GraphQL alias queries: roughly a dozen requests cover 200 repositories. Incremental sweeps only ask for issues updated since the last run; periodic deep sweeps reconcile closures.
- Background sweeps on an interval you choose, native desktop notifications, a tray icon with unread count, and a global summon shortcut.
- Honors GitHub rate limits and secondary limits, retries transient failures, and keeps working when a repo disappears.

**Triage**
- Inbox of new issues and new replies, plus lenses for *Assigned to me*, *Mentioned*, *Needs reply*, *Created by me*, *Stale*, *Snoozed* and *All issues*, each with an Open / Closed / All switch.
- Full closed-issue history, loaded quietly in the background, so you can search everything you ever had.
- A filter language with autocomplete: `repo:` `owner:` `label:` `-label:` `assignee:@me` `author:` `is:unread|open|closed` `no:assignee|label` `sort:` plus full-text search. Save any filter as a view.
- Swipe a card right to sweep it, left to snooze it. Bulk-select with `X` or Shift-click.
- Every repo gets its own signature color, so you always see where an issue lives.

**Working an issue**
- GitHub-accurate rendering of bodies and comments, with code copy buttons and in-app navigation for linked issues.
- Comment with Markdown, live preview, `@mention` and `:emoji:` autocomplete, and drafts that survive restarts.
- Quote-reply to any comment or to a text selection. Replies carry an invisible marker so ZIssueSweep shows them as threads; on GitHub they look like normal quote replies.
- React with any of GitHub's eight reactions on the issue or on any comment.
- Add and remove labels, **create and edit labels** in place with a live preview, set assignees, assign yourself, close as completed / not planned / duplicate, reopen, rename, edit the body, edit or delete your own comments.
- Open new issues in any repo, with labels and assignees.

**Everything else**
- Command palette (`Ctrl/⌘ K`) for issues, repos, lenses, views and actions.
- Overview dashboard: unread, needs reply, assigned, open and stale counts, a 26-week activity heatmap, the busiest repos and who has been waiting longest.
- Activity feed of everything the sweeps caught.
- Repository manager: pin, mute, exclude, rediscover.
- Ink and Paper themes, six accents, cozy or compact density, and a reduce-motion switch.
- Keyboard-first throughout. Press `?` for the full list.

<table>
<tr>
<td><img src="docs/screenshots/paper.jpg" alt="Paper theme" /></td>
<td><img src="docs/screenshots/overview.jpg" alt="Overview dashboard" /></td>
</tr>
</table>

## Getting started

### 1. Install

Download the installer for your platform from [Releases](https://github.com/TheHolyOneZ/ZIssueSweep/releases): `.deb`, `.rpm` or `.AppImage` for Linux, `.msi` or `.exe` for Windows. macOS builds are not published yet.

Or build it yourself (see [Development](#development)).

### 2. Connect GitHub

On first launch ZIssueSweep asks for access:

- **GitHub CLI**: if `gh` is installed and signed in, one click imports its token.
- **Personal access token**: paste a [classic token](https://github.com/settings/tokens/new?scopes=repo,read:org&description=ZIssueSweep) with the `repo` and `read:org` scopes, or a fine-grained token with *Issues: read & write* and *Metadata: read* on all repositories.

The token is stored in your operating system's keychain (Secret Service on Linux, Credential Manager on Windows). If no keychain is available it falls back to a file that only your user can read, and Settings tells you which one is in use.

### 3. Sweep

The first sweep imports open issues. Anything updated within the import window (14 days by default) starts unread; older issues start as read so your inbox is not flooded. From then on, every sweep only brings in what changed.

## Keyboard

| Keys | Action |
| --- | --- |
| `J` / `K` | Next / previous issue |
| `Enter` | Open issue |
| `E` | Sweep (mark read) |
| `Shift` `E` | Sweep everything in view |
| `U` | Mark unread |
| `X` | Select for bulk actions |
| `S` | Snooze |
| `L` / `A` | Edit labels / assignees |
| `Shift` `A` | Assign me to the selection or focused issue |
| `C` / `R` | Comment / reply to latest comment |
| `Shift` `C` | Close or reopen |
| `O` | Open on GitHub |
| `N` | New issue |
| `/` | Filter |
| `Ctrl/⌘` `K` | Command palette |
| `Ctrl/⌘` `R` | Sweep now |
| `G` then `I` `O` `A` `R` `S` | Go to inbox, overview, activity, repositories, settings |
| `[` | Toggle sidebar |
| `?` | Show all shortcuts |

## Filter syntax

Every list has an **Open / Closed / All** switch, and the filter bar understands these tokens:

| Token | Meaning |
| --- | --- |
| `is:open` · `is:closed` · `is:all` | Issue state. Lists start on open; `is:all` shows every issue you ever had |
| `is:unread` · `is:needs-reply` | Unread, or the last word is not yours |
| `repo:name` · `-repo:name` | Only or never this repository |
| `owner:org` · `-owner:org` | Only or never this owner |
| `label:bug` · `-label:wontfix` | With or without a label |
| `assignee:@me` · `-assignee:@me` | Assigned or not assigned to someone |
| `author:@me` · `-author:@me` | Opened or not opened by someone |
| `no:label` · `no:assignee` · `no:comment` · `no:milestone` | Missing a field |
| `reason:completed` · `reason:not-planned` · `reason:duplicate` | Why a closed issue was closed |
| `milestone:v2.0` | In a milestone |
| `updated:<7d` · `created:>30d` · `closed:<1m` | Recent (`<`) or older (`>`), in `d`, `w`, `m` or `y` |
| `comments:>5` · `reactions:>2` | Busy or popular issues |
| `sort:updated` · `created` · `oldest` · `closed` · `least-updated` · `comments` · `reactions` · `repo` | Ordering |
| `#123` or any words | Issue number or full-text search |

Closed issues are loaded in the background as **closed history** (Settings → Sweeping). By default every closed issue is kept, so `is:all` really is everything; you can limit it to 90 days or a year, or turn it off.

## How it works

```
crates/zis-core   Rust: GitHub GraphQL/REST client, sweep engine, SQLite cache, filters
src-tauri         Rust: Tauri commands, keychain, scheduler, tray, notifications
src               React + TypeScript: the interface and its design system
```

- **Discovery** pages through `viewer.repositories` and `repositoriesContributedTo`.
- **Sweeps** send one GraphQL query per batch of 12 repositories, each aliased as `node(id:)` with `issues(filterBy: { since })`. Repos with more results get follow-up pages. Three batches run at once.
- **Diffing** compares each result with the cache to produce *new issue*, *new comment*, *closed* and *reopened* events. Activity by you is marked read automatically.
- **Unread state** is a per-issue record of the last seen update time and comment count.
- **Storage** is a local SQLite database with full-text search (FTS5) in your app data directory. Nothing is sent anywhere except to `api.github.com`.

## Development

Requirements: Rust (stable), Node.js 22+, pnpm 10.

Linux also needs the WebKitGTK toolchain:

```bash
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev librsvg2-dev libayatana-appindicator3-dev libxdo-dev libssl-dev libdbus-1-dev
```

Install dependencies:

```bash
pnpm install
```

Run the desktop app with hot reload:

```bash
pnpm tauri dev
```

Run only the interface in a browser, backed by a mock of 200 repositories and a few thousand issues (no token needed):

```bash
pnpm dev
```

Mock mode accepts URL parameters such as `?theme=paper`, `?accent=violet`, `?density=compact`, `?onboarding=1` and `?latency=400`.

Checks:

```bash
pnpm lint && pnpm typecheck && pnpm test
```

```bash
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
```

Build installers for your platform:

```bash
pnpm tauri build
```

TypeScript types for everything the backend returns are generated from the Rust models with `ts-rs` into `src/bindings` whenever the core tests run (`pnpm bindings`).

Pushing a `v*` tag runs the release workflow, which builds installers for Linux and Windows and attaches them to a draft release.

## License

ZIssueSweep is free software, licensed under the [GNU General Public License v3.0 or later](LICENSE).
Bundled fonts (Bricolage Grotesque, Instrument Sans, JetBrains Mono) are licensed under the SIL Open Font License.
