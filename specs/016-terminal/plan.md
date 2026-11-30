# 016 Terminal plan

## 1. Background process

- `src/shared/bridge-contract.ts`. `terminal.start` becomes a union on `program` of two strict objects. `claude` keeps its fields, `shell` has only `id`, `workspace`, `cols` and `rows`. `registry.test.ts` covers each refused field.
- `src/main/platform/user-shell.ts` with its test. `shellCandidates(platform, env, accountShell)` is pure and `userShell()` takes the first runnable one. `-l` on macOS, none on Linux, `-NoLogo` on Windows. `user-environment.ts` keeps its own rule.
- `src/main/terminal/terminal-sessions.ts`. `launch` splits into a Claude part, unchanged, and a shell part with no hooks, conversation or version check, on `claudeEnvironment(childEnvironment())`. The hooks-off timer and the key rules skip a shell. `isUnseen` is true for one only with no known process. `endingOf` reads a shell's exit code as ended.
- The same file, crashes. A `lost` flag replaces the hold in `quitStates` and in `freeGone`, which tells no second exit. A shell's survivor is ended by `endHeld` after `Hold` gives up `sessionId` to a narrower type, and nothing about it is saved. Tests cover both.
- `src/main/processes/listed-processes.ts`. `SessionRoot` gets `shell`, and a shell root counts as the shell above its children. Tests cover a direct child of each kind of root, for the list and for Stop.
- `quit-question.ts` and `close-question.ts`. Words that fit both, with their tests. `sessions.closing` answers the same shape.

Proof, the unit tests.

## 2. Interface

- `use-sessions.ts`. `OpenTab` gets `program`. `openTerminal(ref)` shows the one there or opens it and leaves the resume marks alone. `agents` and `agentsOf` leave terminals out, and `showStart(ref)` goes back to the Claude Code tab. The limit sentence names terminals too.
- Every use of `all`, `listed` and `tabsOf` is checked. Agents, Needs you, pixels, tiles, the guide, finished turns and the next step take agents only. Tabs, moving, closing, process reads, gone workspaces and the count before removing a repo take both.
- `session-names.ts`. A terminal is always Terminal and takes no part in numbering.
- `terminal-view.tsx`. It starts by program. A shell offers no prompt target and takes no title, drop, image paste or Shift+Enter rule, and its sentences are its own.
- `session-tabs.tsx`, `sessions-pane.tsx` and a new `new-session-menu.tsx` on Base UI's menu, its item and look shared with `workspace-menu.tsx` through `ui/`. `ui/icon.tsx` gets `terminal`, and the registry `terminal.open`.

Proof, the real app in light and dark.

## 3. Proof and docs

- `verify/scenarios/terminal` with an empty `.zshrc` in its user home, so zsh asks nothing, and `verify/journeys/terminal.ts`, which works in PowerShell too. No fixed sleeps.
- `SATELLITE.md` (the one text box, sessions, running processes, and the decision that ruled out plain terminals, now under Rejected), `ARCHITECTURE.md` (the bridge rows, Terminal, Running processes, the folder layout and what a hostile page can do), `DESIGN.md`, specs 004 and 009, and the skills `satellite-stack` and `satellite-verify`.
- `./scripts/check`, every journey, an independent review and a security review in fresh contexts.
- Status Done and this plan deleted once every item above is proven, and before the pull request.
