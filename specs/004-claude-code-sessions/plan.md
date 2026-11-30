# Session tabs plan

Names, one width and rearranging for the tab strip. Nothing crosses the bridge, since xterm.js already parses every session's output, hidden ones included, and reports OSC 0 and 2 titles through `onTitleChange`.

## Decisions

- A title is untrusted text and only ever a label. It is cleaned with `promptText`, loses one leading status symbol and is cut to 80 characters. An empty title keeps the last name, `Claude Code` clears it and a title holding a Windows path is ignored, since the Windows console reports the program's path as a title.
- The view reports at most four titles a second, and a name that did not change updates nothing.
- Names live in memory. A restart of the session clears its name, and notifications keep their own words.
- Equal names in a workspace take a number, by the order the sessions were opened, so moving a tab renames nothing.
- The tab order changes in the session state. The terminals are drawn in the order they were opened, so a move never touches a terminal's element.
- Native drag and drop as in the sidebar, with Move this session left and right in the command menu as the way without dragging, announced to screen readers. No new dependency.

## Tasks

1. **Names.** `src/renderer/sessions/session-names.ts` with `nameFromTitle` and `shownNames`, and `session-names.test.ts` for hostile text, symbols, Windows paths and repeated names.
2. **State.** `use-sessions.ts` gains `title`, `opened` and the shown `name` on each tab, `retitle(terminalId, title)` and `move(key, before)`. `terminal-view.tsx` reports titles through `onTitle`, and `sessions-pane.tsx` draws terminals by `opened`. Proof, a driver run that moves a tab and reads no resize and no second start.
3. **Every place a number shows.** The tabs, the Agents page, the tiles, Needs you, Running processes and the close question take `name`. Proof, `inbox.test.ts` and screenshots.
4. **Strip.** `ui/tabs.tsx` gives every tab 160px. `session-tabs.tsx` drags and shows the drop line. `file-tabs.tsx` and `diff-tab.tsx` lose their own width. Proof, `box` reads and screenshots in light and dark.
5. **Commands.** `session.left` and `session.right` in `command-registry.ts` and `app-window.tsx`, with the announcement.
6. **Proof and docs.** The `sessions` journey reads a name that came from a title and moves a tab, on all three systems. Then this spec, spec 015, `SATELLITE.md`, `DESIGN.md`, `ARCHITECTURE.md`, `BRAND.html` and skill `satellite-stack` where they are wrong, and this plan goes.
