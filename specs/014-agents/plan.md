# 014 Agents, Board plan

Two pull requests on `spec/014-agents-board` and then `spec/014-agents-drag`.

## Research

The repo view already keeps every terminal mounted in one stage in `sessions-pane.tsx` and moves them with grid placement. Layout libraries of nested panels would put each terminal under its own parent, and moving one would restart its renderer, so the board keeps the one stage and places tiles absolutely from a small pure layout. Columns of stacks follow how tiling window managers that scroll by columns arrange windows, one direction of resize at a time. Dividers follow the window's own `ColumnDivider`, a `separator` with arrow keys. Dragging uses the platform's drag events with a private data type, so the folder and file drops keep theirs.

## First pull request, the board

1. `src/renderer/repo-view/board-layout.ts` and its test. The board as columns of keyed tiles with shares, evened out for an area and a cell, kept to the live sessions, place order, rectangles in pixels with 6px gaps, resizing a divider with a 160 by 96 floor, sharing a divider evenly, swapping in, taking off, and the terminal size a tile holds. Proof, `board-layout.test.ts`.
2. `src/renderer/repo-view/use-board.ts`. The board and the view choice for the run, kept to the live sessions. Proof, the run in the real window.
3. `src/renderer/repo-view/board-stage.tsx`. Dividers, the strip with its plus, the tile's minus and the compact state card. `repo-view.tsx` gains the repo in the tile header and `BoardHeader`. Proof, screenshots in light and dark.
4. `src/renderer/sessions/sessions-pane.tsx`. Board placement of the tiles in the stage beside the repo view's grid. Proof, the run in the real window, typing into a tile after it moved.
5. `src/renderer/window/app-window.tsx`, `page.tsx`, `agents-page.tsx`. The centre's tile view is a repo or the board, Show every agent opens the last view, the tile keys run in place order and swap strip cells in, Even out and fill. Proof, the `repo-view` journey gains Agents to Board with tiles from two workspaces.
6. `DESIGN.md`, `SATELLITE.md`, skill `satellite-verify` where the board changes what they say.

## Second pull request, drag to arrange

1. `board-layout.ts` gains placing a key beside, above or below a tile. Proof, the test.
2. `board-stage.tsx` and `sessions-pane.tsx` gain dragging headers and strip cells, the drop zones and their label. Proof, a run in the real window and screenshots.
3. Docs, status Done, this plan deleted.
