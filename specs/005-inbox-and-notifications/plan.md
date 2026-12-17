# 005 Inbox as a button and a page, plan

The Inbox list leaves the top of the sidebar. An Inbox button with a count badge sits in the sidebar's foot between Agents and Settings, where the Agents shortcut hint was, and opens Inbox as a page in the centre.

## Tasks

1. `src/renderer/inbox/inbox-page.tsx` replaces `inbox-list.tsx`. It uses `Page` as `agents-page.tsx` does, with Sessions first, then Pull requests, each newest first. An item shows the project's 18px tile, the workspace icon, the workspace, the project and the sentence, with Open and Dismiss under the pointer or on focus. Up and Down move between items, Enter opens and Delete or Backspace dismisses. Focus is kept when an item leaves. With nothing waiting it says Nothing needs you. No wait time, as decided before.
2. `inbox.ts` `inboxRows` puts rows with a session reason first, newest first in each group, and a row's session reasons before its pull request reason, so Cmd+J and the page share one order. Tests in `inbox.test.ts`.
3. `app-window.tsx` gets a `{ kind: "inbox" }` page and an `inbox.show` command, Show Inbox, with no shortcut of its own. It toggles like Agents. Opening an item closes the page.
4. `sidebar.tsx` drops the `inbox` slot. The foot gets the Inbox button, `inbox-open`, with `data-guide="inbox"`, its badge `inbox-count` in signal orange showing only above 0 and reading 99+ past 99, and an accessible name like Inbox, 3 waiting. `CommandRow` gains a way to hide its key hint, used by Agents in the foot.
5. Guide step 4 anchors on the button with no band. Update `guide-placement.test.ts`.
6. Journeys `inbox`, `frame`, `deck`, `codex`, `grok`, `custom-agent` and `pull-request` open Inbox through `inbox-open` before they press an item, and read the count from the badge, its absence meaning 0.
7. Docs, spec 005 scope, decisions and acceptance, `SATELLITE.md` Inbox and the Left row, `DESIGN.md` Inbox and the sidebar foot, `ARCHITECTURE.md` where it names `inbox-list.tsx`, the verify skill rows. Spec 005 back to Done and this plan deleted when it merges.

## Proof

`./scripts/check`, the journeys above, and scenarios `inbox` and `needs-permission` by looking in light and dark at the foot, the page, the empty page and the guide's step 4.
