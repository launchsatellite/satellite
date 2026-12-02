# Plan, answer cards

Builds the answer card and its setting from spec 005, in one pull request on `spec/005-answer-cards`.

## Tasks

1. **Setting.** `answerCards` in `interfaceState` and `defaultInterfaceState` (`src/shared/bridge-contract.ts`), `interface.json` version 9 with version 8 read as cards on (`src/main/state/interface-file.ts`), the Settings row under Notifications (`src/renderer/settings/settings-page.tsx`) and the two commands (`src/renderer/commands/command-registry.ts`, `src/renderer/window/app-window.tsx`). Proof, `src/main/state/interface-file.test.ts` on a version 8 file, and the commands in the journey.
2. **Which session gets the card.** `src/renderer/answer-card/card-queue.ts`, from the Inbox reasons, the sessions on screen and those put off with Not now. Proof, `card-queue.test.ts`.
3. **The terminal moves.** `TerminalView` opens xterm in a container it owns and moves that container into a slot it is given, then back, so nothing remounts or restarts, and treats the slot as shown (`src/renderer/terminal/terminal-view.tsx`). `SessionsPane` passes the slot to the session with the card and reports which sessions are on screen (`src/renderer/sessions/sessions-pane.tsx`). Proof, the journey.
4. **The card.** `src/renderer/answer-card/answer-card.tsx`, folded, open, Back to work, Not now, fold on an outside click, the name opening the workspace, too narrow opening the workspace, placed in the centre column of `app-window.tsx`. Proof, the journey and shots in dark and light.
5. **Journey.** The `inbox` journey answers alpha in the card while beta stays selected, checks the stand-in's resize to the card and back, and the command turning cards off and on. Proof, `npm run journeys -- inbox`.
6. **Docs.** `SATELLITE.md`, `ARCHITECTURE.md` where the terminal and focus are described, `DESIGN.md` for the card, skill `satellite-verify` for the journey row, spec 005 Done, this plan deleted.
