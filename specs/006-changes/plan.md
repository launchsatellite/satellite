# Plan, all files in one scroll

Today the diff tab draws `diff.path` through one `FileDiff`. All files draws every listed file through the same `FileDiff`, one block per file in one scroll container, and only blocks near the screen exist.

| Task | Files | Proof |
| --- | --- | --- |
| A viewer that lays its content out in an outer scroll. The editor stays as tall as the screen, sticks while its block passes, and takes its own scroll from the outer one | `src/renderer/diff/editor-flow.ts`, `diff-view.tsx`, `side-view.tsx`, `read-only-editor.tsx` | a 300 line file read top to bottom in the scroll, by eye |
| The stack, block heights, the blocks near the screen, one anchor that keeps what you read in place, one file read at a time | `src/renderer/changes/diff-stack.tsx`, `stack-places.ts`, `file-diff.tsx` | unit test on the places, driver run with a file above growing, a file leaving and 5,000 files |
| The mode, the current file following the scroll, N and P across files | `use-review.ts`, `use-open-diffs.ts`, `diff-pane.tsx`, `app-window.tsx`, `use-centre-tabs.ts`, `src/web/web-rail-reads.tsx` | driver run on keys across borders, journey `changes` |
| Docs | spec 006, its index row, `SATELLITE.md`, `ARCHITECTURE.md`, `DESIGN.md`, skill `satellite-verify` | read against the code |
