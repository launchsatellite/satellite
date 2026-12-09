# 022 Deck Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Every task also follows skills `satellite-workflow`, `satellite-conventions`, `satellite-stack` and `satellite-verify`.

**Goal:** A Deck, one room outside every project at `~/.satellite/deck`, with its plate in the sidebar, sessions, Files, Running and extension views, and its sessions in Inbox, Agents, the Board and notifications.

**Architecture:** The Deck is a reserved workspace ref, `{ projectId: deckId, workspace: "main" }`, never a stored project. In the background process `withDeck(store, home)` wraps the project store so `project(deckId)` answers a synthetic `StoredProject` for the Deck's folder, and only the features allowed in the Deck get the wrapped store, so changes, pull requests, workspaces, looks and profiles still answer `not-found` for it with no new code. In the interface a `deckView(folder)` joins the projects in one `places` list that every cross-project surface reads, while the sidebar's Projects and every project command keep reading `projects`.

**Tech Stack:** Electron, TypeScript, React 19, Tailwind, zod, vitest, the verify driver.

**Spec:** [spec.md](spec.md)

## Global Constraints

- Folder `join(home, "deck")`, made only by `deck.prepare`, mode `0700` off Windows, refused when the path is a link or a file. Satellite never writes into it afterwards and never removes it.
- `deckId` is the fixed uuid `5a7e1117-de0c-4000-8000-000000000000`, valid for `z.uuid()`. The ref is always `{ projectId: deckId, workspace: "main" }`.
- No `git` and no `gh` ever runs with the Deck's folder as its folder.
- The Deck runs on your setup. Nothing reads `profileOf(deckId)`, so an unreadable profiles file never stops it.
- Exact copy: `Deck`, `Ask anything, try an idea`, `<session> needs you`, `Your room in Satellite`, `Ask anything, try an idea, shape Satellite. One folder that's yours.`, `Go to the Deck`, `Show in the file manager`, `Satellite couldn't make the Deck's folder.`
- Shortcut: command `deck.show`, key `0`, Cmd+0 on macOS, Ctrl+Shift+0 elsewhere.
- Tokens and sizes from DESIGN.md only, no raw colours. Voice rules from AGENTS.md, no colons in prose.
- Each stage is one pull request under about 800 changed lines, `./scripts/check` green, `/code-review high` and `/security-review` before push.

## Review Focus

- `~/.satellite/deck` is a symlink or a file when the Deck opens. Expected, `deck.prepare` refuses with `Satellite couldn't make the Deck's folder.` and follows no link. Test in Task 1.
- `~/.satellite/deck` is swapped for a link after it was made. Expected, `withDeck(...).project(deckId)` checks with `lstat` on every resolve and the session or Files answers the gone sentence, never following the link. Test in Task 1.
- A project whose folder holds `~/.satellite`, such as a dotfiles repository at the home folder, is removed. Expected, Deck sessions and reads keep running. Test in Task 2.
- The Deck's folder is deleted while sessions run. Expected, a new session refuses with the existing gone sentence, and the next `deck.prepare` makes the folder again. Test in Task 1.
- A page sends `changes.list`, `pullRequest.read`, `workspaces.copy-branch`, `looks.*` or `profiles.use` with the Deck's id. Expected, `not-found` and no tool run. Test in Task 2.
- The profiles files are unreadable. Expected, a Deck session still starts on your setup while project sessions refuse as today. Test in Task 2.
- A restart with the Deck selected and a Claude Code conversation recorded there. Expected, the selection and the resume offer survive, since neither the interface state nor `sessions.json` prunes the Deck's ref. Test in Task 2, proof in Task 4.

---

## Stage 1 · `spec/022-deck` pull request 1, the background process

### Task 1: The Deck's folder and its store

**Files:**
- Create: `src/shared/deck.ts`, `src/main/deck/deck.ts`, `src/main/deck/deck.test.ts`
- Modify: `src/main/workspaces/worktree-folders.ts:32` (export `makePlainFolder`)

**Interfaces:**
- Produces, in `src/shared/deck.ts`: `deckId: string`, `deckRef: WorkspaceRef`, `deckName = "Deck"`, `isDeck(projectId: string): boolean`.
- Produces, in `src/main/deck/deck.ts`: `deckFolder(home: string): string`, `prepareDeck(home: string): Promise<string>`, `withDeck(store: ProjectStore, home: string): ProjectStore`, `deckProject(home: string): StoredProject` (`{ id: deckId, path: deckFolder(home), workspaces: [] }`).

- [ ] **Step 1: Write the failing tests** in `deck.test.ts` on a temp home from `scripts/`' temp folder helper: `prepareDeck makes the folder with mode 0700 off Windows`, `prepareDeck refuses a link in the Deck's place` (expects `BridgeFailure` code `failed` and the exact sentence), `prepareDeck refuses a file in the Deck's place`, `prepareDeck makes the folder again after it was removed`, `withDeck answers the Deck for deckId and leaves list() alone`, `withDeck refuses a link put in the Deck's place after it was made`, `withDeck passes every other id to the store`, `sessionFolder answers the Deck's folder through withDeck and the gone sentence once it is removed`.
- [ ] **Step 2: Run** `npx vitest run src/main/deck` and see them fail on the missing module.
- [ ] **Step 3: Implement.** `prepareDeck` reuses `makePlainFolder` and `restrictToUser`. `withDeck(...).project(deckId)` answers `deckProject(home)` without preparing it, so a removed folder reaches `sessionFolder`'s gone sentence, and it `lstat`s the path first and throws `not-found` with the gone sentence when it is a link. `available` answers `true` for the Deck.
- [ ] **Step 4: Run** `npx vitest run src/main/deck` and see them pass.
- [ ] **Step 5: Commit** `feat(deck): give the Deck its folder and a place in the store`

### Task 2: The Deck through sessions, files, notices and extensions

**Files:**
- Modify: `src/shared/bridge-contract.ts` (requests `deck.prepare` `{}` → `{ folder: string }` max 4096, `deck.reveal` `{}` → `{}`), `src/main/deck/deck.ts` (`deckHandlers`), `src/main/main.ts:195-202,294-303,326,337-372`, `src/main/terminal/terminal-sessions.ts:800,1104`, `src/main/inbox/notice-subject.ts`, `src/main/files/folder-listing.ts:180`, `src/main/files/files-handlers.ts:98`, `src/main/files/name-index.ts:25`, `src/main/extensions/extension-handlers.ts:210,347`, `src/main/platform/` (`revealInFolder` gains its second caller), `src/main/bridge/registry.test.ts`
- Test: `src/main/deck/deck.test.ts`, `src/main/inbox/notice-subject.test.ts`, `src/main/files/folder-listing.test.ts`, `src/main/terminal/terminal-sessions.test.ts`, `src/main/extensions/extension-handlers.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces: `deckHandlers(home: string, onReady: () => void): Pick<BridgeHandlers, "deck.prepare" | "deck.reveal">`. `deck.prepare` answers the folder with the home folder shown as `~`, as `command-text.ts` shortens it. `listFolders(root, folders, signal?, { ignores = true } = {})`. `readNames(root, signal?, limit?, timeoutMs?, { git = true } = {})`, which with `git: false` walks the folder itself, links not followed, bounded by the same limit and time.

- [ ] **Step 1: Write the failing tests.** `noticeSubject names the Deck` answers `{ project: "Deck", parent: null, workspace: null }` for `deckRef`. `readNames with git false finds names with no git run` (a folder inside a temp repository, expects only the folder's own names and zero `readGit` calls). `removing a project that holds the home stops nothing in the Deck`. `listFolders with ignores false runs no git` (a folder with no repository, `checkIgnored` mocked with `vi.mock`, expects zero calls and every entry `ignored: false`). `a Deck session starts on your setup` (fake profile store whose `profileOf` throws, expects the launch env to have no overlay), and the same for an extension helper's `overlayOf(deckId)`. `the extension store accepts the Deck` (`place({ id, project: deckId })` resolves). `deck.prepare answers the folder and calls onReady once`. In `registry.test.ts`, spies for both channels and a case that `deck.prepare` with any field is `invalid-request`.
- [ ] **Step 2: Run** `npx vitest run src/main` and see the new tests fail.
- [ ] **Step 3: Implement.** In `main.ts` build `const deckStore = withDeck(projects.store, home)` and pass it only to `createTerminalSessions`' `folder` and `createFiles`. `noticeSubject` and the extension store's `place` read `store.list()`, so each gets an explicit `isDeck` branch, `noticeSubject` answering the name `Deck`. `stopSessions` and `stopProject` at `main.ts:287-291` leave out folders inside `deckFolder(home)`. Changes, pull requests, workspaces, looks and profiles keep `projects.store`. Add `${deckId}/main` to the recorded set at l.195 and `deckRef` to `last.keepOnly` at l.297. `onReady` calls `watch.watchProjects([...list, deckProject(home)])`, and `recorded` adds `deckProject(home)` once ready. In `terminal-sessions.ts` skip `profileOf` for the Deck at l.800 and l.1104. In `extension-handlers.ts:210` `overlayOf` answers the empty overlay for the Deck, so a helper shown there runs on your setup. The files handler passes `{ ignores: !isDeck(...) }` to `listFolders` and `{ git: !isDeck(...) }` to `readNames`.
- [ ] **Step 4: Write the refusal test** in `registry.test.ts` or each handler's test: `changes.list`, `pullRequest.read` and `workspaces.copy-branch` with `deckRef` answer `not-found`, with `runGit` and `runTool` spies never called.
- [ ] **Step 5: Run** `npm test` and `npm run typecheck`, all green.
- [ ] **Step 6: Record** rows for `deck.prepare` and `deck.reveal` in the Bridge table of `ARCHITECTURE.md`, a Deck section after Sessions and `deck/` in its Folder layout, and add `revealInFolder`'s second caller to skill `satellite-stack`.
- [ ] **Step 7: Commit** `feat(deck): run sessions, files and views in the Deck`, then the stage's check, reviews and pull request per `satellite-workflow`.

## Stage 2 · pull request 2, the plate and the room

### Task 3: Places, the plate, the tile and the sidebar's top

**Files:**
- Create: `src/renderer/deck/deck-view.ts`, `src/renderer/deck/deck-line.ts`, `src/renderer/deck/deck-line.test.ts`, `src/renderer/deck/deck-plate.tsx`, `src/renderer/deck/use-deck.ts`
- Modify: `src/renderer/ui/project-tile.tsx` (the Deck draws `Twin` on a neutral tile at every size), `src/renderer/ui/icon.tsx` (a `compose` icon, a square with a pencil), `src/renderer/projects/sidebar.tsx:614-651` (New workspace becomes a small ghost icon `CommandButton` with test id `sidebar-new-workspace` before Hide the sidebar, the `Lockup` and the filled button go, a `deck` slot comes first under the top row, then Search or run a command)
- Delete: `src/renderer/ui/lockup.tsx`, once nothing imports it

**Interfaces:**
- Produces: `deckView(folder: string): ProjectView`, one `main` workspace named `Deck` with `branch: null`, `missing: null`. `placesOf(projects: readonly ProjectView[] | undefined, deck: ProjectView | undefined): ProjectView[] | undefined`, the Deck first. `plateLine(tabs: readonly SessionTab[]): { text: string; needs: boolean }`. `useDeck(): { deck: ProjectView | undefined; open: () => Promise<boolean> }`, which calls `deck.prepare` every time the Deck opens, by the plate, Go to the Deck or a selection restored at start, so a folder removed during the run is made again on the next open. `DeckPlate({ tabs, shown, onOpen })` with `data-testid="deck-plate"`.

- [ ] **Step 1: Write the failing tests** in `deck-line.test.ts`: no tabs gives `Ask anything, try an idea`. A tab needing you gives `<name> needs you` with `needs: true` and wins over a working one. Otherwise working beats done beats running beats idle, ties by tab order. A tab with no name yet uses the agent's name, as its tab does.
- [ ] **Step 2: Run** `npx vitest run src/renderer/deck` and see them fail.
- [ ] **Step 3: Implement** `deck-line.ts`, then the plate per DESIGN.md: `bg` with a `line` edge and a 10px corner, 8px inside the sidebar's rows, a 28px tile with a 7px corner on `hover` with a `ctl` edge, Deck at 13px semibold, the readout in Geist Pixel 11, the line at 12px `dim`, `sigfg` and a `signal` edge mixed into `line` while needs is true, `sel` with a `ctl` edge while shown, focus ring 2px with a 2px gap. One `button`, accessible name `Deck, <state>, <line>`.
- [ ] **Step 4: Rework the sidebar's top** as Files says, and run `npm run journeys -- frame guide`, which press `sidebar-new-workspace`, green.
- [ ] **Step 5: Run** the tests and `npm run typecheck`, green.
- [ ] **Step 6: Commit** `feat(deck): draw the Deck's plate first in the sidebar, under New workspace as an icon`

### Task 4: Opening the Deck

**Files:**
- Create: `src/renderer/deck/deck-header.tsx`, `verify/scenarios/deck/scenario.json`, `verify/journeys/deck.ts`
- Modify: `src/renderer/window/app-window.tsx` (l.463-475 selection check, l.499-517 `forgetGone`, l.721 `selectedProject`, l.750-755 `newWorkspaceIn` skips the Deck, so it falls back to the first project, l.780-791 `changesHere` splits into `filesHere` and `gitHere`, l.941-963 panel listing, l.1639 registry, l.1741-1753 session commands, l.2310-2399 `centre`, l.2355 header, l.2410-2497 `panelViews`), `src/renderer/commands/command-registry.ts` (`deck.show`), `src/renderer/sessions/sessions-pane.tsx:296` (an `empty` sentence prop), `src/renderer/rail/` (first tab label `Deck`), `verify/journeys.ts`

**Interfaces:**
- Consumes: Tasks 2 and 3.
- Produces: `DeckHeader({ folder, running, onReveal })` with test ids `deck-header` and `deck-reveal`. `gitHere: WorkspaceRef | null`, null for the Deck, gating `useChanges`, `usePullRequests`, Ready, Changes, Commits and Worktrees. `filesHere` gating Files and Running.

- [ ] **Step 1: Write the scenario.** One project `alpha`, the Claude Code stand-in printing `Claude Code stand-in`, naming its session `Plan the week`, posting `UserPromptSubmit` then `PermissionRequest` on Enter, the Codex stand-in, and the extension fixture with a rail view.
- [ ] **Step 2: Write the journey** `deck`, kept small as journeys are. The plate shows `Ask anything, try an idea` and `deck/` is absent from the home. Enter on the focused plate shows `deck-header` and the empty sentence, and `deck/` exists. Start Claude Code, wait for `Claude Code stand-in`, the plate's line reads `Plan the week` with the working pixel and count 1.
- [ ] **Step 3: Write the scenario steps** the PR proves with `npm run --silent verify -- deck ...`. Cmd+0 from Agents opens the Deck. The rail's first tab reads Deck, Files lists the folder and shows a file the stand-in writes by itself, no `changes-panel`, `ready-panel`, `commits-panel` or `worktrees-panel`. The Terminal tab, Codex and a custom agent each start in the folder. New workspace opens in `alpha`. A restart shows the Deck again with its resume offer. Ctrl+Shift+0 is checked on Windows and Linux from `main`'s journey run and by hand on Windows, where an input language hotkey may hold it.
- [ ] **Step 4: Run** `npm run --silent verify -- deck` followed by the Step 3 steps, and `npm run journeys -- deck`, and see them fail.
- [ ] **Step 5: Implement** in `app-window.tsx`: `places = placesOf(projects, deck)` replaces `projects` in the selection check, which waits while a restored Deck selection is still preparing so it never clears it, and clears it only if `deck.prepare` fails while the Deck is still selected, `forgetGone`, `selectedProject`, the inbox filter at l.1313, the switcher at l.1394 and `everyTile`. The sidebar's Projects, project menus, `aboutRepo` and project commands keep `projects`. `centre()` draws `DeckHeader` for the Deck. `deck.show` selects `deckRef`, calls `open()` and closes any page, as a workspace row does.
- [ ] **Step 6: Run** the journey and the scenario with its Step 3 steps again, both pass, and `./scripts/check` green.
- [ ] **Step 7: Fix the docs** the room made wrong, in this pull request. `SATELLITE.md` gets the Concepts row Deck, a Deck section after Sessions, the Left column row with the Deck first, no mark and no filled New workspace button, since New workspace stays as an icon in the top row, the rail's title row, principle 6's sentence on what lives in `~/.satellite` and the Decisions rows from the spec. `DESIGN.md` gets the plate under Components, the sidebar's top row with New workspace as an icon and no lockup, the Deck's header and its empty sentence. `specs/015-layout/spec.md` gets the sidebar's top and the rail's first tab, and `EXTENSIONS.md` and `specs/021-extensions/spec.md` the view context in the Deck.
- [ ] **Step 8: Shoot** `shot=window` in light and dark with the Deck empty and with a session, for the pull request.
- [ ] **Step 9: Commit** `feat(deck): open the Deck with its sessions, Files and Running`

## Stage 3 · pull request 3, everywhere else

### Task 5: Inbox, Agents, the Board and the answer card

**Files:**
- Modify: `src/renderer/inbox/inbox-list.tsx:46-62`, `src/renderer/inbox/inbox.ts`, `src/renderer/sessions/agent-list.ts:97`, `src/renderer/sessions/agents-filter.tsx`, `src/renderer/board/board-tiles.tsx:65`, `src/renderer/answer-card/answer-card.tsx:37`, `src/renderer/sessions/closing-place.ts:12`, `src/renderer/projects/use-projects.ts:15`, `src/renderer/window/app-window.tsx` (passes `places`)
- Test: `src/renderer/sessions/agent-list.test.ts`, `src/renderer/inbox/inbox.test.ts`, `verify/journeys/deck.ts`

**Interfaces:**
- Consumes: `places`, `isDeck`, `deckName`.

- [ ] **Step 1: Write the failing tests.** `agentList` with `places` holds a Deck session under its state group with place `Deck` and no project. `inboxRows` keeps a Deck row. `workspaceLabel(deckView(...), main)` answers `Deck`.
- [ ] **Step 2: Run** them and see them fail.
- [ ] **Step 3: Implement.** Each list takes `places`, and so does the Agents filter's check of the chosen ids, so the Deck chip filters instead of falling back to All. A Deck row names Deck alone with its tile, an Inbox row has no project after the name, the filter's Deck chip comes after All and before the projects, a Board tile header leaves out the project, the answer card and the close question name Deck.
- [ ] **Step 4: Prove in the scenario** with `verify` steps, the journey left as it is. After the needs-you press, Inbox has a row `Deck` with `Claude Code needs you.`, the verify notices file names Deck, Cmd+J opens the Deck, Agents lists it with the Deck chip first, Board shows its tile, and the extension fixture's view reads its context name `Deck` and stores a file under `extensions/<id>/data/<deckId>`.
- [ ] **Step 5: Fix the docs** these lists made wrong, `SATELLITE.md`'s Session, Inbox and Agents sentences, `specs/005-inbox-and-notifications/spec.md` (rows name a project) and `specs/014-agents/spec.md` (chips per project).
- [ ] **Step 6: Run** the tests, the journey, `./scripts/check`, all green.
- [ ] **Step 7: Commit** `feat(deck): show the Deck's sessions in Inbox, Agents and the Board`

### Task 6: Spec done

**Files:**
- Modify: `specs/022-deck/spec.md` (status Done, every acceptance box ticked with its proof), `specs/README.md` (Done)
- Delete: `specs/022-deck/plan.md`

- [ ] **Step 1: Read** `SATELLITE.md`, `DESIGN.md`, `ARCHITECTURE.md`, `EXTENSIONS.md` and the skills once more against the final code, and fix what an earlier stage missed.
- [ ] **Step 2: Run** `./scripts/check`, green.
- [ ] **Step 3: Commit** `docs(deck): finish spec 022` with Task 5, in pull request 3.
