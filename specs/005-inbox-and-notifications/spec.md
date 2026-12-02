# 005 Inbox and notifications

Status **Done** · Depends on **004**

## Why

With agents in many workspaces, the cost is not knowing which one is blocked. Inbox puts every workspace that needs the user in one list, and a notification reaches them when the window is not in front.

## Scope

- Inbox near the top of the sidebar, under the command menu row and above the projects, with a count that always shows. Its rows show only while something waits. It lists every workspace with a session that needs the user across all projects, or whose pull request does (spec 008), newest first by when the workspace started needing them, each with one sentence saying why. A row leads with the project's tile and the workspace icon of [002](../002-shell-and-projects/spec.md) in needs you, then the workspace's name and its project, the sentence under them. Two projects whose names read the same once cleaned show their parent folder. The user's home folder reads Home, as a project or as a parent, so no account name shows.
- Selecting an Inbox row opens that workspace on the session that has waited longest and puts focus in its terminal without typing anything, or on Ready when its pull request is why it is listed (spec 008). The terminal drops a key held from before it took focus until the next fresh press.
- Go to what needs you, on Cmd+J or Ctrl+Shift+J on Windows and Linux, works from anywhere and opens the next workspace in the Inbox order after the selected one the way its row does, wrapping to the top after the last.
- A workspace leaves Inbox by itself when nothing there needs the user. Nothing about it is stored.
- A needs you that arrives while the Settings page covers the sidebar shows as a toast, "A workspace needs you. Back to work shows it in Inbox." Pages in the centre leave the sidebar in view, so they need none.
- A system notification when a workspace starts needing the user while the window is hidden, minimised or not focused. One per workspace entering Inbox, at most one every 5 seconds, and the workspaces that enter in between gathered into one that counts every workspace waiting. A notification names one workspace only when no other waits, so it always states everything waiting. Its words are Satellite's own with the cleaned workspace and project names, never anything a session said or ran. Clicking it brings the window forward and opens the workspace a single notification named while it still needs the user, otherwise the newest that does. One about a workspace's session closes by itself once no session there needs the user, even when its pull request still does. Any other closes once no workspace it named or counted needs the user. Answering Claude Code's question with Enter, a digit, Shift+Tab or Escape changes that session's status at once, before the approved work finishes.
- The app icon carries the Inbox count on macOS and on Linux launchers that support it. Windows shows no count.
- One setting turns notifications off, `notifications` in `interface.json`, flipped by Turn notifications off and Turn notifications on in the command menu. Inbox and its count keep working while it is off.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| Inbox names the list in the sidebar, while needs you stays the state of a session or pull request | Needs you for both | One word for the list and another for the state, so a sentence about either reads once. |
| Notifications only for needs you | Notifications when work finishes | Signal stays rare, so it always means the user is the blocker. |
| A finished turn stays out of Inbox, its row keeping the done pixel until seen ([002](../002-shell-and-projects/spec.md)) | Listing finished turns in Inbox | A finished turn waits on nothing, so it is news to glance at, never a blocker. |
| Inbox in the sidebar | A view in the centre | The centre belongs to the agent, and Inbox stays in sight whatever is selected. |
| Inbox derived from session statuses in both processes | A stored list | Every reason ends with its session and every session ends with its page load, so nothing is worth keeping. |
| One notification per workspace entering Inbox, at most one every 5 seconds, a burst gathered into one | One per session or per request | A burst across many workspaces never floods the system. A need may be announced up to 5 seconds late. |
| Satellite's own words and cleaned names in a notification | What the session asked | Notifications show on lock screens and stay in the system's history, and some systems read markup in the body. |
| The switch stops notifications only | Turning off the count too | The count is the size of Inbox. A silent app icon is the system's per-app setting. |
| A setting in `interface.json` with two commands, shown in Settings | A store of its own | The theme is chosen the same way, and Settings (spec 012) draws the same state. |

## Not in scope

Which pull requests need the user belongs to spec 008, which lists them here.

## Acceptance

- [x] A session asking for permission in a workspace that is not selected appears in Inbox with its reason. Proof, the `inbox` journey, which lists alpha asking while beta is selected, and `src/renderer/inbox/inbox.test.ts` on the reason's sentence.
- [x] Answering the session removes the row. Proof, the same journey.
- [x] Inbox keeps its header and count at 0 and shows rows only while something waits. Proof, the `inbox` journey, which reads the count at 0 at launch and after the answer with the row gone.
- [x] With the window unfocused, needing the user raises one notification, and not a second one for the same reason. Proof, the `inbox` journey with the recording notifier, and the controller's unit tests.
- [x] Cmd+J, or Ctrl+Shift+J on Windows and Linux, opens alpha from beta on the session that needs you with focus in its terminal. Proof, the `inbox` journey, and `src/renderer/inbox/inbox.test.ts` on the order and the wrap.
- [x] A needs you arriving while Settings is open shows the toast. Proof, scenario `needs-permission` with Settings opened while alpha's Claude Code turns to ask.
- [x] With notifications off, none is raised and Inbox still fills. Proof, the driver with the recording notifier, and `src/main/inbox/notices.test.ts`.
