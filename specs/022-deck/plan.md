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

- [ ] **Step 1: Write the failing tests** in `deck.test.ts` on a temp home from `scripts/`' temp folder helper: `prepareDeck makes the folder with mode 0700 off Windows`, `prepareDeck refuses a link in the Deck's place` (expects `BridgeFailure` code `failed` and the exact sentence), `prepareDeck refuses a file in the Deck's place`, `prepareDeck makes the folder again after it was removed`, `withDeck answers the Deck for deckId and leaves list() alone`, `withDeck passes every other id to the store`, `sessionFolder answers the Deck's folder through withDeck and the gone sentence once it is removed`.
- [ ] **Step 2: Run** `npx vitest run src/main/deck` and see them fail on the missing module.
- [ ] **Step 3: Implement.** `prepareDeck` reuses `makePlainFolder` and `restrictToUser`. `withDeck(...).project(deckId)` answers `deckProject(home)` without preparing it, so a removed folder reaches `sessionFolder`'s gone sentence. `available` answers `true` for the Deck.
- [ ] **Step 4: Run** `npx vitest run src/main/deck` and see them pass.
- [ ] **Step 5: Commit** `feat(deck): give the Deck its folder and a place in the store`

### Task 2: The Deck through sessions, files, notices and extensions

**Files:**
- Modify: `src/shared/bridge-contract.ts` (requests `deck.prepare` `{}` → `{ folder: string }` max 4096, `deck.reveal` `{}` → `{}`), `src/main/deck/deck.ts` (`deckHandlers`), `src/main/main.ts:195-202,294-303,326,337-372`, `src/main/terminal/terminal-sessions.ts:800,1104`, `src/main/inbox/notice-subject.ts`, `src/main/files/folder-listing.ts:180`, `src/main/files/files-handlers.ts:98`, `src/main/extensions/extension-handlers.ts:210,347`, `src/main/platform/` (`revealInFolder` gains its second caller), `src/main/bridge/registry.test.ts`
- Test: `src/main/deck/deck.test.ts`, `src/main/inbox/notice-subject.test.ts`, `src/main/files/folder-listing.test.ts`, `src/main/terminal/terminal-sessions.test.ts`, `src/main/extensions/extension-handlers.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces: `deckHandlers(home: string, onReady: () => void): Pick<BridgeHandlers, "deck.prepare" | "deck.reveal">`. `deck.prepare` answers the folder with the home folder shown as `~`, as `command-text.ts` shortens it. `listFolders(root, folders, signal?, { ignores = true } = {})`.

- [ ] **Step 1: Write the failing tests.** `noticeSubject names the Deck` answers `{ project: "Deck", parent: null, workspace: null }` for `deckRef`. `listFolders with ignores false runs no git` (a folder with no repository, `checkIgnored` mocked with `vi.mock`, expects zero calls and every entry `ignored: false`). `a Deck session starts on your setup` (fake profile store whose `profileOf` throws, expects the launch env to have no overlay), and the same for an extension helper's `overlayOf(deckId)`. `the extension store accepts the Deck` (`place({ id, project: deckId })` resolves). `deck.prepare answers the folder and calls onReady once`. In `registry.test.ts`, spies for both channels and a case that `deck.prepare` with any field is `invalid-request`.
- [ ] **Step 2: Run** `npx vitest run src/main` and see the new tests fail.
- [ ] **Step 3: Implement.** In `main.ts` build `const deckStore = withDeck(projects.store, home)` and pass it only to `createTerminalSessions`' `folder`, `createFiles`, `createExtensions` and `noticeSubject`. Changes, pull requests, workspaces, looks and profiles keep `projects.store`. Add `${deckId}/main` to the recorded set at l.195 and `deckRef` to `last.keepOnly` at l.297. `onReady` calls `watch.watchProjects([...list, deckProject(home)])`, and `recorded` adds `deckProject(home)` once ready. In `terminal-sessions.ts` skip `profileOf` for the Deck at l.800 and l.1104. In `extension-handlers.ts:210` `overlayOf` answers the empty overlay for the Deck, so a helper shown there runs on your setup. The files handler passes `{ ignores: !isDeck(workspace.projectId) }`.
- [ ] **Step 4: Write the refusal test** in `registry.test.ts` or each handler's test: `changes.list`, `pullRequest.read` and `workspaces.copy-branch` with `deckRef` answer `not-found`, with `runGit` and `runTool` spies never called.
- [ ] **Step 5: Run** `npm test` and `npm run typecheck`, all green.
- [ ] **Step 6: Record** rows for `deck.prepare` and `deck.reveal` in the Bridge table of `ARCHITECTURE.md`, a Deck section after Sessions and `deck/` in its Folder layout, and add `revealInFolder`'s second caller to skill `satellite-stack`.
- [ ] **Step 7: Commit** `feat(deck): run sessions, files and views in the Deck`, then the stage's check, reviews and pull request per `satellite-workflow`.

## Stage 2 · pull request 2, the plate and the room

### Task 3: Places, the plate and the tile

**Files:**
- Create: `src/renderer/deck/deck-view.ts`, `src/renderer/deck/deck-line.ts`, `src/renderer/deck/deck-line.test.ts`, `src/renderer/deck/deck-plate.tsx`, `src/renderer/deck/use-deck.ts`
- Modify: `src/renderer/ui/project-tile.tsx` (the Deck draws `Twin` on a neutral tile at every size), `src/renderer/projects/sidebar.tsx:651` (a `deck` slot before `{inbox}`)

**Interfaces:**
- Produces: `deckView(folder: string): ProjectView`, one `main` workspace named `Deck` with `branch: null`, `missing: null`. `placesOf(projects: readonly ProjectView[] | undefined, deck: ProjectView | undefined): ProjectView[] | undefined`, the Deck first. `plateLine(tabs: readonly SessionTab[]): { text: string; needs: boolean }`. `useDeck(): { deck: ProjectView | undefined; open: () => Promise<boolean> }`, which calls `deck.prepare` once when the Deck is first shown or was selected at start. `DeckPlate({ tabs, shown, onOpen })` with `data-testid="deck-plate"`.

- [ ] **Step 1: Write the failing tests** in `deck-line.test.ts`: no tabs gives `Ask anything, try an idea`. A tab needing you gives `<name> needs you` with `needs: true` and wins over a working one. Otherwise working beats done beats running beats idle, ties by tab order. A tab with no name yet uses the agent's name, as its tab does.
- [ ] **Step 2: Run** `npx vitest run src/renderer/deck` and see them fail.
- [ ] **Step 3: Implement** `deck-line.ts`, then the plate per DESIGN.md: `bg` with a `line` edge and a 10px corner, 8px inside the sidebar's rows, a 28px tile with a 7px corner on `hover` with a `ctl` edge, Deck at 13px semibold, the readout in Geist Pixel 11, the line at 12px `dim`, `sigfg` and a `signal` edge mixed into `line` while needs is true, `sel` with a `ctl` edge while shown, focus ring 2px with a 2px gap. One `button`, accessible name `Deck, <state>, <line>`.
- [ ] **Step 4: Run** the tests and `npm run typecheck`, green.
- [ ] **Step 5: Commit** `feat(deck): draw the Deck's plate in the sidebar`

### Task 4: Opening the Deck

**Files:**
- Create: `src/renderer/deck/deck-header.tsx`, `verify/scenarios/deck/scenario.json`, `verify/journeys/deck.ts`
- Modify: `src/renderer/window/app-window.tsx` (l.463-475 selection check, l.499-517 `forgetGone`, l.721 `selectedProject`, l.747-751 `newWorkspaceIn` skips the Deck, l.780-791 `changesHere` splits into `filesHere` and `gitHere`, l.941-963 panel listing, l.1639 registry, l.1741-1753 session commands, l.2310-2399 `centre`, l.2355 header, l.2410-2497 `panelViews`), `src/renderer/commands/command-registry.ts` (`deck.show`), `src/renderer/sessions/sessions-pane.tsx:296` (an `empty` sentence prop), `src/renderer/rail/` (first tab label `Deck`), `verify/journeys.ts`

**Interfaces:**
- Consumes: Tasks 2 and 3.
- Produces: `DeckHeader({ folder, running, onReveal })` with test ids `deck-header` and `deck-reveal`. `gitHere: WorkspaceRef | null`, null for the Deck, gating `useChanges`, `usePullRequests`, Ready, Changes, Commits and Worktrees. `filesHere` gating Files and Running.

- [ ] **Step 1: Write the scenario.** One project `alpha`, the Claude Code stand-in printing `Claude Code stand-in`, naming its session `Plan the week`, posting `UserPromptSubmit` then `PermissionRequest` on Enter, the Codex stand-in, and the extension fixture with a rail view.
- [ ] **Step 2: Write the journey** `deck`: the plate shows `Ask anything, try an idea` and `deck/` is absent from the home. `click=deck-plate` shows `deck-header` and the empty sentence, and `deck/` exists. Start Claude Code, wait for `Claude Code stand-in`, the plate's line reads `Plan the week` with the working pixel and count 1. The rail's first tab reads Deck, Files lists the folder, no `changes-panel`, `ready-panel`, `commits-panel` or `worktrees-panel`. Press Enter, the plate has the needs edge and the line `Plan the week needs you`. Restart the app, the Deck is shown and its resume offer is there. Cmd+0 from Agents opens the Deck.
- [ ] **Step 3: Run** `npm run --silent verify -- deck` and `npm run journeys -- deck` and see them fail.
- [ ] **Step 4: Implement** in `app-window.tsx`: `places = placesOf(projects, deck)` replaces `projects` in the selection check, `forgetGone`, `selectedProject`, the inbox filter at l.1313, the switcher at l.1394 and `everyTile`. The sidebar's Projects, project menus, `aboutRepo` and project commands keep `projects`. `centre()` draws `DeckHeader` for the Deck. `deck.show` selects `deckRef`, calls `open()` and closes any page, as a workspace row does.
- [ ] **Step 5: Run** the journey and the scenario again, both pass, and `./scripts/check` green.
- [ ] **Step 6: Shoot** `shot=window` in light and dark with the Deck empty and with a session, for the pull request.
- [ ] **Step 7: Commit** `feat(deck): open the Deck with its sessions, Files and Running`

## Stage 3 · pull request 3, everywhere else and the docs

### Task 5: Inbox, Agents, the Board and the answer card

**Files:**
- Modify: `src/renderer/inbox/inbox-list.tsx:46-62`, `src/renderer/inbox/inbox.ts`, `src/renderer/sessions/agent-list.ts:97`, `src/renderer/sessions/agents-filter.tsx`, `src/renderer/board/board-tiles.tsx:65`, `src/renderer/answer-card/answer-card.tsx:37`, `src/renderer/sessions/closing-place.ts:12`, `src/renderer/projects/use-projects.ts:15`, `src/renderer/window/app-window.tsx` (passes `places`)
- Test: `src/renderer/sessions/agent-list.test.ts`, `src/renderer/inbox/inbox.test.ts`, `verify/journeys/deck.ts`

**Interfaces:**
- Consumes: `places`, `isDeck`, `deckName`.

- [ ] **Step 1: Write the failing tests.** `agentList` with `places` holds a Deck session under its state group with place `Deck` and no project. `inboxRows` keeps a Deck row. `workspaceLabel(deckView(...), main)` answers `Deck`.
- [ ] **Step 2: Run** them and see them fail.
- [ ] **Step 3: Implement.** Each list takes `places`. A Deck row names Deck alone with its tile, an Inbox row has no project after the name, the filter's Deck chip comes after All and before the projects, a Board tile header leaves out the project, the answer card and the close question name Deck.
- [ ] **Step 4: Extend the journey**: after the needs-you press, Inbox has a row `Deck` with `Claude Code needs you.`, the verify notices file names Deck, Cmd+J opens the Deck, Agents lists it with the Deck chip first, Board shows its tile, and the extension fixture's view reads its context name `Deck` and stores a file under `extensions/<id>/data/<deckId>`.
- [ ] **Step 5: Run** the tests, the journey, `./scripts/check`, all green.
- [ ] **Step 6: Commit** `feat(deck): show the Deck's sessions in Inbox, Agents and the Board`

### Task 6: Docs true, spec done

**Files:**
- Modify: `SATELLITE.md` (Concepts row Deck, the sidebar sentence of Layout, a Deck section after Sessions, Decisions rows from the spec), `DESIGN.md` (the plate under Components, the Deck's header and empty sentence under App), `EXTENSIONS.md` (a view in the Deck gets a place named Deck with its folder as its context, data kept under the Deck's id), `specs/022-deck/spec.md` (status Done, every acceptance box ticked with its proof), `specs/README.md` (Done), skill `satellite-extensions` if its context paragraph names projects only
- Delete: `specs/022-deck/plan.md`

- [ ] **Step 1: Read** every doc for sentences the Deck made wrong, such as "every view shows the selected workspace" and "everything belongs to a project".
- [ ] **Step 2: Fix them** in place, current state only, no dates, no colons in prose.
- [ ] **Step 3: Run** `./scripts/check`, green, including the docs check.
- [ ] **Step 4: Commit** `docs(deck): describe the Deck and finish spec 022`, then the reviews and the pull request.
