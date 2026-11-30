# Plan for 017 Agent choice

Two pull requests, each with its own review and green `main` run.

## 1. Codex and Start

1. **Reports.** `src/main/sessions/status-reports.ts` holds a pure reader that finds OSC 7501 in a chunked stream, ended by BEL or ST, 4096 characters at most, and answers known states only. Proof, unit tests with split, oversized, unknown, nested and broken reports, and a test in `src/main/platform/pty.test.ts` that a real pseudo terminal passes one through on every system. If Windows drops them, Codex there keeps a status that can't be seen, and the spec says so.
2. **Codex launch.** `src/main/sessions/codex-launch.ts` builds every argument. `tools.ts` finds `codex` on `PATH`, and the minimum version check joins Claude Code's. Proof, unit tests of the arguments, the lookup and the version.
3. **Sessions.** `terminal.start` takes a third strict shape for `codex` with `resume` and `firstMessage`. In `terminal-sessions.ts` a Codex session has no hooks, settings file, recorded conversation or key and output rules. Reports drive its state and free it from being unseen. Resume is refused as the spec says. Proof, unit tests of the bridge and the sessions, and Claude Code's own tests unchanged.
4. **Last used agent.** It joins the saved interface state, with a migration that reads an older file as Claude Code. It changes after a successful start. Proof, unit tests of the store.
5. **Interface.** `session-names.ts` names agents, `use-sessions.ts` opens the chosen one, and the menu, the empty workspace, the New workspace page, the tabs, the close question, stop reasons, the missing sentence, Agents, Needs you and the repo view take the agent's name. Proof, unit tests of the pure rules, and the real window in light and dark.
6. **Proof.** A stand-in `verify/stand-ins/codex.ts`, its scenario and journey `codex`.
7. **Docs.** `SATELLITE.md`, `ARCHITECTURE.md`, `DESIGN.md`, specs 003, 004, 005, 014, 015 and 016, and the skills, wherever they say every agent is Claude Code.

## 2. Custom agents

1. **Store.** `src/main/agents/` keeps saved agents in the Satellite home with strict bounds, and parses a command into a program and arguments. Proof, unit tests.
2. **Question.** Every save asks in a system dialog that shows every argument with hidden characters marked. Under a live verify driver it records the question and accepts it, as the quit question does, so Cancel is proven by unit tests. Proof, unit tests and journey `custom-agent`.
3. **Start.** `terminal.start` takes a strict shape with a saved agent's id. Windows batch files are refused, and `spawnPty` hands node-pty an empty list when there are no arguments, so it quotes a path with spaces. `interface.json` becomes version 8. Proof, unit tests of the bridge, the launch, the arguments and the saved state.
4. **Settings and menus**, the journey, the docs and a security review.

The last pull request sets Done and deletes this plan.
