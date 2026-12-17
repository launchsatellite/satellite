# 023 Agent work plan

Three pull requests, each proven in the real app before it is pushed.

## 1. The plate, `spec/023-agent-work`

The sidebar shape the feature needs, specified in [002](../002-shell-and-projects/spec.md) and [022](../022-deck/spec.md).

- `src/renderer/ui/plate.tsx`, the plate the Deck had alone, a 28px tile, name, most urgent pixel and count, one live line and an optional readout at the line's right.
- `src/renderer/ui/project-tile.tsx`, the 28px size with a 7px corner.
- `src/renderer/deck/deck-plate.tsx` draws through the plate. `deck-line.ts` gains the line for a project with no session.
- `src/renderer/projects/plate-rows.ts` and `src/renderer/projects/sidebar.tsx`, a project is its plate, pressing it opens the main workspace, its caret folds, every other workspace one level under it with pull requests read as merged folded into one line.
- `src/renderer/projects/workspace-groups.ts`, `board-tiles.tsx` and `app-window.tsx` keep their nesting for the Board, the rail and the page, unchanged.
- Docs, `DESIGN.md` project row and plate, `SATELLITE.md` sidebar, specs 002 and 022.
- Proof, `deck-line.test.ts` and a new `plate-rows.test.ts` for the row order, the merged fold and the count, scenarios `nested-worktrees`, `two-projects` and `deck` in light and dark, `./scripts/check`, the journeys that press project rows.

## 2. Where agents work, `spec/023-agent-places`

- `src/main/sessions/claude-launch.ts`, `SubagentStart` and `SubagentStop` in `hookEvents` and `hookSettings`.
- `src/main/sessions/hook-listener.ts`, the body's `cwd` and `tool_input` paths, bounded, read for tool events.
- `src/main/sessions/agent-work.ts`, the pure record of places per session, with `agent-work.test.ts`.
- `src/main/terminal/terminal-sessions.ts`, feeds it, resolves a path to a workspace through a new `workspaceAt` option, and emits `sessions.work`.
- `src/main/main.ts`, `workspaceAt` from the project store.
- `src/shared/bridge-contract.ts`, the `sessions.work` event.
- Proof, unit tests, `./scripts/check`, `claude-launch.test.ts`.

## 3. The worktree page, `spec/023-worktree-page`

- `src/renderer/sessions/use-sessions.ts`, places per tab, `workOf(ref)` and `pixelFor` raised to working.
- `src/renderer/sessions/sessions-pane.tsx`, the sentences and actions.
- `src/renderer/window/app-window.tsx`, Go to opens the workspace with that tab.
- `verify/stand-ins/claude.ts`, a hook step's path fields relative to the session's folder. Scenario `agent-work`, journey `agent-work`.
- Docs, `SATELLITE.md`, `ARCHITECTURE.md` if it names hook events, spec 023 Done, this plan deleted. Spec 004 keeps its own status.
