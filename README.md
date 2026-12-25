<div align="center">

<img src="public/zis.svg" width="96" alt="ZIssueSweep logo" />

# ZIssueSweep

**Every issue and pull request. Every repo. One sweep.**

A desktop inbox for GitHub issues and pull requests across every repository you own, maintain or contribute to.
Read, reply, review, label, assign and merge without opening a single repo page.
If you mostly report bugs to other people's projects, it keeps track of those too: open an issue on any repository, check whether someone already reported it, and see when a maintainer answers.

Linux, Windows and macOS. Built with Tauri 2, Rust, React and TypeScript.

**[Download it from zsync.eu/zissuesweep](https://zsync.eu/zissuesweep/#download)**

</div>

![Inbox with a pull request open](docs/screenshots/inbox.jpg)

## Why

GitHub tells you about new issues by email, and its home feed doesn't show them at all. Checking 200 repositories by hand is not a plan. ZIssueSweep sweeps all of them in the background, keeps a local cache, and shows you what changed since you last looked. A quiet sweep of 200 repositories costs a handful of API points, because repositories that didn't move are skipped after a cheap check.

## What it does

**Sweeping**
- Finds every repository you own, every organization repository you belong to, every one you collaborate on, and optionally every one you contributed to. Add any other repository by `owner/name`.
- Checks which repositories moved with one batched request per fifty repositories, then fetches only those. GitHub's notifications feed, where the token allows it, tells it about mentions and review requests early.
- Sweeps on an interval you pick and sends a system notification when someone replies, a new issue or pull request opens, a review is requested or submitted, checks fail or you're assigned. Clicking it opens that item. While you're looking at the window, the same news shows as a notice in its corner. It keeps an unread count in the tray and comes forward from anywhere with a global shortcut.
- Repositories you only report to or contribute to bring in just your threads: what you opened, commented on, were mentioned or assigned in, or follow. One GitHub search per sweep finds them, so a big project you filed one bug on doesn't flood your lists. Switch a repository to everything in Repositories, or all of them in Settings → Sweeping.
- Issues you open or comment on in any other repository come in too, even when ZIssueSweep never found that repository, and so do issues you subscribed to on GitHub once there's activity (Settings → Sweeping → Your threads anywhere; subscriptions need a token that can read notifications).
- Several GitHub accounts at once, including GitHub Enterprise. A repository two accounts can see is swept once, by the account with the most access, and the issue header lets you pick which account makes a change. API budgets are split and shown per account, with the time they fill up again.

**Triage**
- **Open issues** comes first: every open issue with a repository's issues kept together, in the order you pick in Plan, ready to plan, assign, reply or close.
- **One lamp per repository** in a strip under the title bar, on every screen. A lamp is lit while something there is unread and goes out when you have swept it. Point at one for its name, click it to see only that repository.
- Lists for Unread, Planned today, Needs reply, Mentioned, Assigned, Review requests, Created by me, Snoozed, Stale and Everything, each with an Open / Closed / All switch and quick filters. Hide the ones you don't use and put the rest in your order in Settings → Lists; the first one is where the Inbox opens.
- The sidebar's repositories sort by unread, recent activity or name, or in your own order: drag a repository or an owner where you want it, or move it with `Alt` `↑` / `↓`.
- A filter language with highlighting and autocomplete (below). Save any filter as a view.
- Keyboard first: `J`/`K` move through the list, `E` sweeps, `S` snoozes, `L` labels. Pressing a key makes its button flash, so you learn the keys as you go.
- Swipe a row right to sweep it, left to snooze it. Select many with `X` or Shift-click and act on all of them.
- **Sweep session**: one card at a time with big keys for sweep, reply, snooze, label, close and skip, a live tally of what you did, and undo for the last card.
- Every change waits a few seconds before it reaches GitHub, so Undo really undoes it.

![Sweep session](docs/screenshots/session.jpg)

**Planning**
- A **Plan** tab with three views. **Today** shows what you planned for the day, what carried over from earlier days and what you already finished, against a daily limit. **Queue** orders every open issue the way you choose. **Calendar** is a week you drag issues onto.
- The queue keeps a repository's issues next to each other instead of scattering them. Orders stack rules: group by repository, owner, milestone or assignee; put groups with the most open issues, the oldest issue, the latest activity or your pinned repositories first; then sort inside each group by your own drag order, priority labels (`P1`, `priority: high` and the like), age, reactions or comments. Save as many orders as you like.
- Press `P` on any issue or pull request to plan it for a day. It stays in your lists, or you can hide it until that day. Add a reminder for a time on that day.
- The calendar's issues panel lists unplanned, open or closed issues in the same groups. Drag one onto a day, or use its calendar button to pick a date.
- **Auto-plan** fills the coming days from the queue, up to your daily limit and only on the days you work. It shows where everything would land before it changes anything, and one undo takes it all back.
- Private notes on any item (`Shift` `N`), with Markdown. Notes are searchable and show up with `has:note`.
- A morning notification on your planning days lists what's planned, including what carried over. Rules can plan items too.
- Plans, notes and reminders live only in the local database and never reach GitHub.

![Plan calendar](docs/screenshots/plan.jpg)

**Issues**
- Bodies and comments rendered like GitHub, reactions, threaded quote replies, edit and delete your own comments.
- A composer with Markdown preview, `@` mentions, `:emoji:`, and `;` for saved replies. Drafts survive restarts, and a comment GitHub refuses comes back into the reply box.
- Images and videos in replies, new issues, reviews and edited comments: paste, drop or pick them, up to 10 MB each. GitHub accepts them from apps only where you have write access (and not on GitHub Enterprise Server or with fine-grained tokens). Everywhere else **Finish on GitHub** opens the issue in your browser with your text copied.
- What you can change follows your access on GitHub. In a project you only report to, labels, assignees and milestones are shown but not offered, and you can close the issues you opened. Reopen shows only where GitHub allows it: if a maintainer closed your issue, only they can reopen it.
- Labels (with create in place), assignees, milestones, close as completed / not planned / duplicate, reopen, rename. Add and remove sub-issues, and set issue types, where your GitHub supports them.
- Images open full size in place; links to other issues and pull requests open inside the app when they're in your cache.
- **New issue** (`N`) works on any repository: search GitHub or paste a link, fill in the maintainers' template or issue form (GitHub adds the template's labels, like on the website), and see similar issues while you type the title, so you can follow one instead of filing a duplicate. **Finish on GitHub** opens GitHub's own form with everything filled in, for attaching screenshots where you don't have write access. Drafts are kept if you close the dialog.
- **Follow** any issue or pull request from its menu, or paste a link with "Follow an issue by link" in the command palette. Followed threads are swept with your own.
- **Needs reply** and the **Your turn** filter include your own issues once someone else has answered.

**Pull requests**
- Lists for review requested, mine, failing checks, ready to merge and drafts.
- Checks with live status, a review box (comment, approve or request changes), merge with your choice of method and a guard against merging a commit you haven't seen, ready for review.
- A diff of every changed file, highlighted off the main thread.

**Automation**
- **Rules** pair a filter with actions: sweep it, snooze it, plan it, mute the repository, notify me, add a label, assign someone, close it. The editor shows what the rule would match right now. A rule that makes more than 25 changes in one sweep pauses itself.
- **Saved replies** fill in `{{author}}`, `{{repo}}`, `{{number}}`, `{{title}}`, `{{me}}` and `{{date}}`.

**Everything else**
- **Board**: columns by label, assignee, milestone or state. Dragging a card between columns makes the change on GitHub.
- **Overview**: a wall of tiles, one per repository, dark when it is quiet and lit when something is unread. Below it, who has waited longest for you, totals, and 26 weeks of opened and closed items.
- **Activity**: every change the sweeper saw, filterable, kept for 90 days.
- **Repositories**: pin, mute, exclude, recolor, add and remove, and choose whether each one sweeps everything or only your threads.
- **Start over** in Settings → Data: rescan everything from scratch while keeping your accounts and preferences, or reset everything back to a fresh install.
- **Appearance**: seven themes (Night watch, Blackout for OLED screens, Dusk, Forest, High contrast, Day watch and Sepia) or match the system. Four signal colors (sodium amber, helium pink, mercury cyan, xenon white), used only for what is unread or waiting for you. The item your keys act on is marked with an outline, corner brackets or just a tint. Rounded or sharp corners, zoom from 90 to 140 percent (`Ctrl +`, `Ctrl −`, `Ctrl 0`), repository names with or without their owner, cozy or compact rows, a startup animation you can turn off, and Full, Calm or Off motion. The system's reduce-motion setting counts as Calm.
- **Sound**: short sounds for sweeping, snoozing, closing, sending, merging, notices and errors, in three sets (Sonar, Relay, Glass), with a volume slider. "Everything" adds a tick for moving through lists. They're synthesized as they play, so there are no audio files.
- **On every system**: system notifications on Windows, macOS and Linux (Settings → Notifications has a test button), the tray on all three (a template icon that follows the macOS menu bar), clicking the Dock icon on macOS brings back a window closed to the tray, tokens in the system keychain (Keychain, Credential Manager, Secret Service), and start on login. On Linux with NVIDIA's driver, WebKitGTK's DMA-BUF renderer is switched off automatically, because it often draws a blank window there. On Wayland, desktops decide whether apps may use global shortcuts; Settings says how to bind one in your desktop if it doesn't react.
- Command palette (`Ctrl/⌘ K`) that searches titles and comments, runs any command and jumps to any repository.

<table>
<tr>
<td><img src="docs/screenshots/overview.jpg" alt="Overview with a lit tile for every repository that has something unread" /></td>
<td><img src="docs/screenshots/board.jpg" alt="Triage board" /></td>
</tr>
<tr>
<td><img src="docs/screenshots/day.jpg" alt="Day theme with a pull request" /></td>
<td><img src="docs/screenshots/onboarding.jpg" alt="Connecting a GitHub account" /></td>
</tr>
</table>

## Getting started

### 1. Install

Download the installer for your system from the [homepage](https://zsync.eu/zissuesweep/#download) or from [Releases](https://github.com/TheHolyOneZ/ZIssueSweep/releases):

| System | File |
| --- | --- |
| Windows 10 and 11 | `ZIssueSweep_<version>_x64-setup.exe` (installs for you alone) or the `.msi` |
| macOS 11 or later, Apple silicon and Intel | `ZIssueSweep_<version>_universal.dmg` |
| Debian, Ubuntu, Mint | `.deb`, installed with `sudo apt install ./ZIssueSweep_<version>_amd64.deb` |
| Fedora, openSUSE | `.rpm`, installed with `sudo dnf install ./ZIssueSweep-<version>-1.x86_64.rpm` |
| Any other Linux | `.AppImage`, after `chmod +x` |

The builds aren't signed yet, so Windows and macOS warn the first time. On Windows, press **More info**, then **Run anyway**. On macOS, right-click the app and choose **Open**, or run `xattr -dr com.apple.quarantine /Applications/ZIssueSweep.app` once.

Or build it yourself (see [Development](#development)).

### 2. Connect GitHub

On first launch ZIssueSweep asks how to sign in, and walks you through each way step by step:

- **GitHub CLI**: if you use `gh`, run `gh auth login` once and ZIssueSweep borrows its sign-in with one click.
- **Personal token**: make a [classic token](https://github.com/settings/tokens/new?scopes=repo,read:org,notifications&description=ZIssueSweep) with the `repo`, `read:org` and `notifications` scopes and paste it. Fine-grained tokens work too, but GitHub doesn't let them read notifications, so mentions arrive one sweep later.
- **Browser**: goes through a small OAuth App on your own GitHub account, which you make once in about a minute. There's no server in between and no secret to copy:
  1. Open [GitHub's form for a new OAuth App](https://github.com/settings/applications/new).
  2. Name it `ZIssueSweep`, set the homepage to `https://zsync.eu/zissuesweep/` and the callback URL to `http://127.0.0.1/` (GitHub requires one; this sign-in never uses it).
  3. Tick **Enable Device Flow** and press **Register application**.
  4. Copy the **Client ID** from the top of the app's page into ZIssueSweep. GitHub then shows a short code to confirm in your browser. ZIssueSweep asks for `repo`, `read:org` and `notifications`.

For GitHub Enterprise, choose "GitHub Enterprise?" and enter your server's host.

Tokens are stored in your system keychain (Keychain on macOS, Credential Manager on Windows, Secret Service on Linux). Without a keychain they go into a file only your user can read, encrypted with DPAPI on Windows. Settings shows which one is in use. Requests go straight from the app to GitHub.

If GitHub rejects a token later, for example because you revoked it, the account gets a **Sign in again** button. Your lists, plans, notes and drafts stay, and the next sweep continues where the last one stopped. With the GitHub CLI, ZIssueSweep picks up a changed token on its own.

### 3. Sweep

The first sweep imports open issues and pull requests. Anything updated in the last 14 days starts unread unless you were the last to act on it; older items start as read so the inbox isn't flooded. Your own comments never make an issue unread, wherever you wrote them. Closed history loads quietly in the background afterwards.

## Keyboard

Press `?` in the app for the full list, and change any key in Settings → Shortcuts.

| Keys | Action |
| --- | --- |
| `J` / `K` | Next / previous item |
| `Enter` | Open the item |
| `E` | Sweep (mark read) |
| `Shift` `E` | Sweep everything in the list |
| `Shift` `U` | Mark unread |
| `S` | Snooze |
| `R` | Reply |
| `L` / `A` / `M` | Labels / assignees / milestone |
| `T` | Issue type |
| `P` / `Shift` `P` | Plan for a day / plan for today |
| `Shift` `N` | Private note |
| `I` | Assign me |
| `C` / `Shift` `C` | Close / reopen |
| `V` / `Shift` `M` | Review / merge a pull request |
| `X` | Select for bulk actions |
| `U` | Undo |
| `Y` | Copy link |
| `Shift` `O` | Open on GitHub |
| `N` | New issue |
| `/` | Filter |
| `Ctrl/⌘` `K` | Command palette |
| `Shift` `R` | Sweep now |
| `G` then `I` `P` `L` `B` `O` `A` `R` `S` | Inbox, pull requests, plan, board, overview, activity, repositories, sweep session |
| `Ctrl/⌘` `B` | Toggle the sidebar |
| `Alt` `←` / `Alt` `→` | Back / forward |

## Filter syntax

| Token | Meaning |
| --- | --- |
| `is:open` `is:closed` `is:merged` `is:all` | State |
| `is:unread` `is:needs-reply` `is:mentioned` `is:snoozed` | Triage state |
| `is:issue` `is:pr` `is:draft` `type:pr` | Kind |
| `repo:name` `repo:owner/name` `owner:org` | Where it lives |
| `label:bug` `-label:wontfix` | With or without a label |
| `author:@me` `assignee:@me` `involves:@me` | People, `@me` means any of your accounts |
| `no:label` `no:assignee` `no:milestone` `no:comments` | Missing a field |
| `milestone:v2.0` | In a milestone |
| `review:requested` `review:approved` `review:changes` | Pull request reviews |
| `checks:failing` `checks:passing` `checks:pending` | Pull request checks |
| `reason:completed` `reason:not-planned` `reason:duplicate` | Why it was closed |
| `updated:<7d` `created:>30d` `closed:<1m` | Recent (`<`) or older (`>`), in `d`, `w`, `m` or `y` |
| `comments:>5` `reactions:>2` | Busy or popular |
| `planned:today` `planned:overdue` `planned:week` `planned:2026-12-24` `no:plan` | Planned for a day |
| `has:note` | Has your private note |
| `sort:updated` `created` `oldest` `activity` `comments` `reactions` `stale` `repo` | Order |
| `#123` or any words | Number or full-text search over titles, bodies and comments |

Prefix any token with `-` to exclude it. Separate values with commas to match any of them: `label:bug,crash`.

## How it works

```
crates/zis-model   Types shared by every crate and, through generated bindings, the interface
crates/zis-query   The filter language: lexer, parser, validation
crates/zis-github  GitHub GraphQL and REST client, rate-limit governor, device sign-in
crates/zis-store   SQLite cache: one writer thread, pooled readers, full-text search, outbox, undo journal
crates/zis-sync    Sweeps, the outbox worker, rules and notifications, the scheduler
src-tauri          Commands, events, keychain, tray, global shortcut, startup
src                React interface, design system, motion, mock backend
```

- **Probe, then fetch.** Each sweep asks for the newest update time of up to a hundred repositories per request and fetches only the ones that moved. Issues use `filterBy: { since }`; pull requests page by update time until they reach the last sweep.
- **Your threads.** Repositories you don't maintain skip the probe. One `involves:` search per sweep picks up whatever changed in threads you're part of, anywhere on GitHub.
- **Reconcile.** Every six hours the open set of each repository is compared with the cache, which catches closed, transferred and deleted items.
- **Rate limits.** Every request reports its cost, and each kind of work stops at its own floor: loading history pauses at half the hourly budget, regular sweeps at a tenth, and your own clicks can use all of it. Secondary limits back off.
- **The outbox.** Every change is applied locally at once and saved with its inverse. It reaches GitHub when the undo window closes. Changes that can't be safely repeated, like posting a comment, are never retried blindly; after a timeout the app checks whether GitHub applied them. If you quit inside the undo window, they are sent the next time the app starts.
- **Storage.** A local SQLite database in your app data directory. Nothing is sent anywhere except to GitHub.

## Development

Requirements: Rust (stable, 1.88 or newer), Node.js 22+, pnpm 10.

Linux also needs the WebKitGTK toolchain:

```bash
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev librsvg2-dev libayatana-appindicator3-dev libxdo-dev libssl-dev libdbus-1-dev
```

```bash
pnpm install
pnpm tauri dev
```

Browser sign-in asks each person for their own OAuth App's Client ID (see [Connect GitHub](#2-connect-github)) and keeps it in the local database, per host. To ship a build with a Client ID already in it, set `ZIS_GITHUB_CLIENT_ID` when you build; the release workflow reads the repository variable of the same name. A Client ID saved in the app wins over the built-in one.

Run only the interface in a browser, against a mock backend with two accounts, 26 repositories and close to 500 issues and pull requests (no token needed):

```bash
pnpm dev
```

Add `?fresh` to the URL to start at onboarding.

To check the interface against your own data instead, export a copy of the app's cache as a fixture and load it with `?fixture=<url>`. This reads only the copy and never contacts GitHub. The cache lives in `~/.local/share/dev.theholyonez.zissuesweep` on Linux and `%APPDATA%\dev.theholyonez.zissuesweep` on Windows:

```bash
mkdir -p /tmp/zis-copy && cp ~/.local/share/dev.theholyonez.zissuesweep/zis.db* /tmp/zis-copy/
cargo run -p zis-store --example export_fixture -- /tmp/zis-copy/zis.db > /tmp/zis-copy/fixture.json
```

Serve `fixture.json` from any local server that sends `Access-Control-Allow-Origin: *`, then open `http://localhost:1420/?fixture=http://127.0.0.1:<port>/fixture.json`.

Checks:

```bash
pnpm lint && pnpm typecheck && pnpm test
```

```bash
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
```

`src/bindings.ts` is generated from the Rust model by tauri-specta whenever the Rust tests run (`pnpm bindings`), and CI fails if it's out of date.

Build installers for your platform:

```bash
pnpm tauri build
```

Pushing a `v*` tag runs the release workflow. It builds the Windows `.exe` and `.msi`, one macOS `.dmg` for Apple silicon and Intel, and the Linux `.deb`, `.rpm` and `.AppImage`, then attaches them with a `SHA256SUMS.txt` to a draft release. You can also start it by hand. Every run ends in a fresh draft whose text comes from this version's section in `CHANGELOG.md`, replaces an older draft and leaves a published release alone.

## License

ZIssueSweep is free software, licensed under the [GNU General Public License v3.0 or later](LICENSE). A few parts keep their own licenses; their full texts are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md), which is also installed with the app.

- The spark effect in `src/vendor/reactbits` comes from [React Bits](https://reactbits.dev) by David Haz. It stays under its own license, MIT with the Commons Clause, not the GPL: it ships as part of ZIssueSweep, but the component itself may not be sold or redistributed on its own.
- Animation runs on [GSAP](https://gsap.com) under its standard no-charge license.
- Icons are drawn on [Lucide](https://lucide.dev)'s geometry (ISC).
- Archivo and Martian Mono are licensed under the SIL Open Font License.

Made by [TheHolyOneZ](https://github.com/TheHolyOneZ). More projects on [zsync.eu](https://zsync.eu).
