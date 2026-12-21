# 006 Review notes plan

Review notes on the diff tab, pasted into an agent session's prompt. One pull request, `spec/006-review-notes`. The stacked Review tab under Next follows as its own.

## Tasks

1. **The paste.** `src/renderer/changes/review-paste.ts` turns a workspace's notes, its view, base and, for another folder, its folder and branch, into the text. Paths with hidden characters refuse the note. Proof, `review-paste.test.ts` on a range, a caret line, a removed line, a renamed file's base side, the header for another folder and the limits.
2. **Notes in memory.** `src/renderer/changes/use-review-notes.ts` keeps notes per workspace, at most 50 of up to 4000 characters, adds, removes and drops a workspace's notes when it is archived or its project removed. Proof, the journey.
3. **Selection and marks.** `src/renderer/diff/diff-view.tsx`, `side-view.tsx` and `read-only-editor.tsx` give `DiffHandle` the selected lines and their side, a reveal of a range and a lilac gutter mark on noted lines. Proof, the journey and a look at the marks.
4. **The tray.** `src/renderer/changes/review-tray.tsx` holds the note box, the list and Add to the prompt with its menu of sessions. `diff-pane.tsx` adds C and Add note. Proof, the journey and screenshots in light, dark and Dracula at 1440 and 1024.
5. **Into the prompt.** `src/renderer/sessions/prompt-session.ts` sends a paste to one terminal by id, and `sessions-pane.tsx` keeps each agent terminal's paste beside its focus. `app-window.tsx` lists the targets, refuses a session that needs you or ended, selects the target's workspace and shows the session. Proof, journey `changes` reading the stand-in's input, journey `agent-work` for a lead in another folder.
6. **Docs.** `SATELLITE.md` principle 4, the Changes section and the decision row on asking agents, `ARCHITECTURE.md` if the paste path is named there, skill `satellite-verify` for any new step. Spec status Done for this part stays In progress while Next waits.
