# Changelog

## 1.0.1

The window fits smaller screens now, and ZIssueSweep works for people who mostly open issues on other people's projects, not only for maintainers.

- The window no longer opens taller than the screen. With display scaling on a laptop it reached under the Windows taskbar and hid the reply box at the bottom. It now fits the space above the taskbar every time it starts, and it can be made shorter than before. (#1)
- New issue works on any repository on GitHub. Search by name or paste a link. It used to offer only repositories you could write to, so projects you report bugs to were missing. (#1)
- New issue uses the repository's own issue templates and issue forms, including their required fields, and shows the links maintainers point to instead, like Discussions. GitHub adds the template's labels and assignees, the same as on the website, even when you're not a maintainer. (#1)
- While you type the title, New issue lists similar issues in that repository. Follow one to keep it in your lists instead of filing a duplicate. (#1)
- Finish on GitHub opens GitHub's own form with what you wrote, for when you need to attach screenshots. A closed New issue keeps its draft until you send or discard it.
- Repositories you don't maintain bring in only your threads now: what you opened, commented on, were mentioned or assigned in, or follow. Before, every issue of every project you once reported to landed in your lists. Settings, Sweeping switches this back, and the Repositories screen can change it per repository.
- Issues you open or comment on anywhere on GitHub show up, even in repositories ZIssueSweep never found. So do issues you subscribed to on GitHub without commenting, once something happens in them. Stop following one in the app and it stays out.
- Follow any issue or pull request from its menu, or with "Follow an issue by link" in the command palette.
- Needs reply and the Your turn filter include your own issues once someone else answers. In Created by me, Your turn always said 0.

## 1.0.0

The first release: ZIssueSweep rebuilt from scratch, with pull requests, planning and several accounts.

- One inbox for issues and pull requests from every repository you own, maintain or contribute to, swept in the background with a cheap check that skips repositories that didn't move.
- Lists for unread, needs reply, mentioned, assigned, review requests, created by me, snoozed and stale items, with a filter language, saved views and quick filters.
- Keyboard triage with a target lock, swipe to sweep or snooze, bulk actions, and undo for every change before it reaches GitHub.
- Sweep session: one card at a time with big keys and a live tally.
- Issues: comments, reactions, quote replies, labels, assignees, milestones, sub-issues, issue types, close reasons, a Markdown composer with mentions, emoji and saved replies.
- Pull requests: checks, reviews, merge with your chosen method, and a highlighted diff of every file.
- Plan tab: today's list with a daily limit, a queue that keeps each repository's issues together, a calendar to drag issues onto, auto-plan, reminders and private notes.
- Rules that sweep, snooze, plan, label, assign, close or notify, with a live preview of what they would match.
- Board with columns by label, assignee, milestone or state.
- Overview with a radar of every repository, Activity history, and repository management.
- Several GitHub accounts at once, including GitHub Enterprise.
- Sign in with the GitHub CLI, a personal access token, or the browser through your own OAuth App, with a step-by-step guide for each.
- System notifications on Windows, macOS and Linux, a tray with the unread count, a global shortcut and start on login.
- Seven themes and one that follows the system, four signal colors, outline, bracket or tint focus markers, rounded or sharp corners, zoom, density, sounds in three sets, and a startup animation.
- Builds for Windows, macOS (Apple silicon and Intel) and Linux (.deb, .rpm, AppImage).
