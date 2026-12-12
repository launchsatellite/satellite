# 005 Inbox and notifications

Status **Done** · Depends on **004**

## Why

With agents in many workspaces, the cost is not knowing which one is blocked. Inbox puts every workspace that needs the user in one list, and a notification reaches them when the window is not in front.

## Scope

- Inbox near the top of the sidebar, under the command menu row and above the projects, with a count that always shows. Its rows show only while something waits. It lists every workspace with a session that needs the user across all projects, or whose pull request does (spec 008), newest first by when the workspace started needing them, each with one sentence saying why. A row leads with the project's tile and the workspace icon of [002](../002-shell-and-projects/spec.md) in needs you, then the workspace's name and its project, the sentence under them. The Deck's row ([022](../022-deck/spec.md)) names Deck alone, and its notification says the agent is waiting for you in the Deck. Two projects whose names read the same once cleaned show their parent folder. The user's home folder reads Home, as a project or as a parent, so no account name shows.
- Selecting an Inbox row opens that workspace on the session that has waited longest and puts focus in its terminal without typing anything, or on Ready when its pull request is why it is listed (spec 008). The terminal drops a key held from before it took focus until the next fresh press.
- Go to what needs you, on Cmd+J or Ctrl+Shift+J on Windows and Linux, works from anywhere and opens the next workspace in the Inbox order after the selected one the way its row does. After the last Inbox row it continues to the workspaces whose name is semibold in the sidebar ([002](../002-shell-and-projects/spec.md)), each holding a finished turn not opened since, the oldest first, on the session that finished with focus in its terminal, one per press, then wraps to the top. Those workspaces never join Inbox, its count or a notification.
- A workspace leaves Inbox by itself when nothing there needs the user. Nothing about it is stored.
- Dismiss, an × on each Inbox row shown under the pointer or on keyboard focus, takes every reason on that row out of Inbox, its count, the answer card, Go to what needs you, the app icon count and notifications, closing a notification that named only them, until it needs the user again. A session needs the user again the next time its status turns needs you anew, and a pull request once its needs change or it needs the user anew. Nothing about it is stored, so a reload shows everything that still waits.
- A needs you that arrives while the Settings page covers the sidebar shows as a toast, "A workspace needs you. Back to work shows it in Inbox." Pages in the centre leave the sidebar in view, so they need none.
- A system notification when a workspace starts needing the user while the window is hidden, minimised or not focused. One per workspace entering Inbox, at most one every 5 seconds, and the workspaces that enter in between gathered into one that counts every workspace waiting. A notification names one workspace only when no other waits, so it always states everything waiting. Its words are Satellite's own with the cleaned workspace and project names, never anything a session said or ran. Clicking it brings the window forward and opens the workspace a single notification named while it still needs the user, otherwise the newest that does. One about a workspace's session closes by itself once no session there needs the user, even when its pull request still does. Any other closes once no workspace it named or counted needs the user. Answering Claude Code's question with Enter, a digit, Shift+Tab, a click or Escape changes that session's status at once, before the approved work finishes.
- An answer card at the bottom right of the centre when a session needs the user and is not on screen, meaning neither the shown tab of the selected workspace nor a tile on the Board. One card at a time, the session that has waited longest, with how many more wait under it. Folded, it is one line, the project's tile, the workspace icon in needs you, the workspace's name and the sentence its Inbox row would say, plus Dismiss. Clicking it opens the card on that session's own live terminal, the same one its tab holds, fitted to the card, so the user answers with the agent's own keys and stays where they were. Every key goes to the agent, Escape included. Clicking outside the card or its fold control folds it, and the workspace's name opens the workspace the way its Inbox row does. Once the session stops needing the user the card says Back to work for a moment and leaves, and the next one takes its place. Dismiss there works as on the row, for that session alone. In a centre too narrow for the open card, clicking the card opens the workspace instead. The card never takes focus by itself.
- The app icon carries the Inbox count on macOS and on Linux launchers that support it. Windows shows no count.
- One setting turns notifications off, `notifications` in `interface.json`, flipped by Turn notifications off and Turn notifications on in the command menu. Inbox and its count keep working while it is off.
- One setting turns answer cards off, `answerCards` in `interface.json`, on by default, flipped in Settings under Notifications and by Turn answer cards off and Turn answer cards on in the command menu. Inbox, its count and system notifications keep working while it is off.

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
| The answer card shows the session's own terminal, moved into the card and fitted to it | Approve and Deny buttons that type a key, or a copy of the prompt drawn by Satellite | What the user sees is exactly what the agent drew with every option it offers, it works the same for Claude Code, Codex and every agent with a status, and Satellite never types into an agent or reads what it asked. |
| Answers only through the agent's own terminal | Allow and Deny through Claude Code's permission hook | Satellite would read the command and could approve for the agent, which reverses the rule that it only listens. |
| One card, the longest waiting session first | A stack of cards, or newest first like Inbox | One answer at a time, and the oldest ask is the one holding work up longest. |
| The open card leaves every key to the agent | Escape folds the card | Escape is an answer to Claude Code, Codex and Grok Build. |
| No shortcut of its own, Cmd+J still opens the workspace | A second shortcut beside Cmd+J | Every shortcut is one key on Cmd, or Ctrl+Shift elsewhere, and Cmd+J already goes to what needs you. |
| One Dismiss, on each Inbox row and on the answer card, that hides an item everywhere until it needs the user again | Not now on the card only, or a Not now and a separate Dismiss | One word keeps one meaning, and a hidden item that still counted on the app icon or still notified would not be dismissed. Hiding until it needs the user again keeps a new ask from being missed, and nothing stored keeps a reload honest. |
| No wait time on the card or Inbox | A timer counting how long it waited | The order already says who waited longest, and the answer the user owes is the same either way. |

## Not in scope

Which pull requests need the user belongs to spec 008, which lists them here.

## Acceptance

- [x] A session asking for permission in a workspace that is not selected appears in Inbox with its reason. Proof, the `inbox` journey, which lists alpha asking while beta is selected, and `src/renderer/inbox/inbox.test.ts` on the reason's sentence.
- [x] Answering the session removes the row. Proof, the same journey.
- [x] A click that answers in the answer card empties Inbox, the count and the notification at once while the approved work still runs. Proof, scenario `answer-by-click`, and `src/main/sessions/session-status.test.ts` on which clicks count.
- [x] Inbox keeps its header and count at 0 and shows rows only while something waits. Proof, the `inbox` journey, which reads the count at 0 at launch and after the answer with the row gone.
- [x] With the window unfocused, needing the user raises one notification, and not a second one for the same reason. Proof, the `inbox` journey with the recording notifier, and the controller's unit tests.
- [x] Cmd+J, or Ctrl+Shift+J on Windows and Linux, opens alpha from beta on the session that needs you with focus in its terminal. After the last row it opens the oldest finished turn not opened yet. Proof, the `inbox` journey, `src/renderer/inbox/inbox.test.ts` on the order, the finished turns and the wrap, and a run of the built app in scenario `inbox`, where the key opened alpha, done while beta was shown, on its terminal and its row turned idle.
- [x] A needs you arriving while Settings is open shows the toast. Proof, scenario `needs-permission` with Settings opened while alpha's Claude Code turns to ask.
- [x] With notifications off, none is raised and Inbox still fills. Proof, the driver with the recording notifier, and `src/main/inbox/notices.test.ts`.
- [x] With alpha asking while beta is selected, the answer card names alpha, opens on alpha's own terminal at the card's size, takes the answer, says Back to work and leaves with beta still selected, and alpha's terminal returns to its full size once opened. Proof, the `inbox` journey with the stand-in's resize events, and `src/renderer/answer-card/card-queue.test.ts` on which session gets the card.
- [x] No card shows for a session on screen. Proof, `src/renderer/answer-card/card-queue.test.ts`.
- [x] Dismiss on a row or on the card empties Inbox, the count and the app icon count and closes the notification, and the item returns once it needs the user again. Proof, the `inbox` journey dismissing the card with the recorder reading a count of 0 and a close, scenario `needs-permission` dismissing the row in light and dark, `src/main/terminal/terminal-sessions.test.ts` and `src/main/pull-request/pull-request-reads.test.ts` on returning, `src/renderer/inbox/inbox.test.ts` on the page's keys, and `src/main/bridge/registry.test.ts` on the refused requests.
- [x] With answer cards off, no card shows and Inbox still fills, and older `interface.json` files load with cards on. Proof, the `inbox` journey through the command menu, and `src/main/state/interface-file.test.ts`.
