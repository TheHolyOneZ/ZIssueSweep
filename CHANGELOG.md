# Changelog

## 1.0.4

A sweep no longer breaks when a repository was deleted and created again under the same name, and the whole app has a new look built around one idea: if it's lit, it needs you.

- Fixed: "UNIQUE constraint failed: repos.host, repos.owner, repos.name" stopped every sweep once a repository had been deleted and created again, or renamed so that another one took its name. Signing in again couldn't help, because the problem was in the app's own database. It heals by itself on the first sweep, and the new repository keeps your pin, mute, color and sweep settings.
- A problem in the app's own database now says so. Before, it was shown as an "Unexpected response from GitHub", which sent you looking at your token.
- A strip of lamps under the title bar shows every repository on every screen. A lamp is lit while its repository has something unread and goes out when you've swept it. Point at one for its name, click it to see only that repository. A running sweep moves along the strip.
- Overview is a wall of repository tiles now: dark when quiet, tinted with one or two unread, bright from three. It replaces the radar, where busy repositories piled up in the middle.
- The sections have names in the title bar instead of icons down the side, so the lists and the reading pane have more room. In a narrow window they shrink to icons.
- Color means something. Only what waits for you is in the signal color: unread items, your turn, mentions and review requests. Buttons, tabs, switches and the focus marker are neutral.
- Rows start with the title, then a line of the text, then the repository and labels. Labels are a dot and a word, and comments are no longer boxed in.
- With nothing open, the reading pane shows how much is unread and the keys to start with.
- All seven themes were redrawn, and small gray text is easier to read in every one of them.
- The outline that marks the focused row could show up around the row from before, for example after a filter change. It lands on the right one now.
- Overview called items closed in the last 30 days "Closed this week". It says 30 days now.

## 1.0.3

Your own comments stay read, the sidebar sorts repositories the way you want, and Reopen shows only where GitHub allows it.

- A comment you wrote on GitHub's website or in another app no longer brings the issue back as unread with "1 new comment". Answering a thread counts as reading it, like on GitHub. Issues that are stuck as unread for this reason are cleared when you update. (#7)
- The Repositories list in the sidebar has a sort button: Unread first, Recent activity, A to Z or Your order. Drag a repository or an owner to where you want it, or press Alt+Up and Alt+Down on it. Moving one switches to Your order and keeps it. (#5)
- Reopen now asks GitHub whether you may. If a maintainer closed your issue, only they can reopen it, so Reopen and Comment and reopen are gone there and Shift+C says why. (#6)
- Clicking an issue in the list no longer turns off the keyboard. J, K, R, E and the other keys did nothing until you clicked somewhere else.

## 1.0.2

Images in comments and issues, a Sign in again button, and labels you can't change are no longer offered.

- Add images and videos to replies, new issues, reviews and edited comments. Paste them, drop them or use the image button. GitHub takes them from apps only in repositories where you have write access, and up to 10 MB each. Everywhere else the app says so and Finish on GitHub opens the issue in your browser with your text copied. (#2)
- Sign in again: when GitHub rejects a token, the account has a button to renew it in place. Your lists, drafts, plans and notes stay, and changes that were waiting are sent once you're back in. Before, you had to sign out and start over. (#2)
- Accounts shows when your API points are back to 5,000. GitHub gives you that many every hour. (#2)
- Notifications on Windows no longer carry a huge icon. The small one next to the app's name stays. (#3)
- Labels, assignees, milestones and issue types can only be changed where GitHub lets you. They are real labels on GitHub that everyone sees, so in other people's projects you now see them without the buttons. You can still close and reopen issues you opened yourself. Rules skip those repositories too. (#4)
- If you signed in with the GitHub CLI and its token changes, the app picks up the new one on its own.
- A comment GitHub refuses goes back into the reply box instead of being lost, and a comment sent while you're signed out waits for you.
- After a reply, J and K keep moving through the list. The cursor used to jump into the next issue's reply box, and a quoted reply could end up in the wrong issue.
- The last words typed right before switching to another issue are kept in the draft.
- Longer notices are shown in full instead of being cut after one line.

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
