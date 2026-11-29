# The rail and main bar plan

**Goal** One rail page of panels, a diff in the centre and a main bar with one next step, as specs 002, 006, 007, 008, 009, 010, 011 and 015 describe. What is still to build is in the Next sections of 008 and 011.

**Approach** Three pull requests, each complete on its own. Each moves its part of those Next sections into Scope, Decisions and Acceptance, and fixes every doc it makes wrong. The last one deletes this file. Work happens on one branch at a time, by one builder, because the stages share `app-window.tsx`. Each stage gets its own fresh review.

## Constraints for every task

- No new dependency, no new file format and no write to a user's repository.
- Agents own Git. No next step types into Claude Code, and nothing calls a pull request safe.
- Names, subjects and paths are untrusted and draw through `VisibleName` or `visibleText`.
- Both reads of `changes.list` keep their queue, bounds and refresh schedule.
- No code comments. Tests only where skill `satellite-conventions` says they pay, and journeys prove flows only.
- Each stage is looked at in light, dark and a curated theme, at 1440 and 1024 wide. All journeys pass at both widths, then `./scripts/check`.

## What could go wrong, each with its proof

- A file changes while its diff is in front, and its dot must stay clear. Unit test in `opened-files.test.ts`.
- A list that fails or is cut short must not show a wrong total or hide Changes. Unit test in `change-totals.test.ts`.
- A repository turns on signature checks and names a signing program, which must never run. Real git test in `commit-list.test.ts`.
- A session starts working while a next step shows, and the step must go. Unit test in `next-step.test.ts`.
- A hidden or folded rail must open at the panel a readout names. The `frame` journey.

## Settled by the design check

These win over the tasks below where they differ. The specs hold the rules for what people see.

- **Stage 1.** The stamp state becomes explicit in the contract, so an unreadable stamp never reads as a change. Dots need a signal of their own for "final answer on screen", since `onShown` reports text only. `OpenDiff` keeps its view. A kept list never drives `changes.file` before that view's first fresh answer, and the path check and cache limits in the background process stay. The contract tells `main-workspace` apart from the other reasons there is no base.
- **Stage 1.** Untracked entries that are worktrees git lists for this repo are left out of `changes.list` and of the display count only, once `ownWorktreeEntries` has proven they belong to it from file reads under one time limit, with every path those files name compared only as text. The status that Archive reads is untouched. Real git tests use a nested worktree that is not ignored, an unrelated nested repository, and Archive's check seeing both.
- **Stage 2.** The default branch is checked before `isPushed`. With no remote, the main folder's current branch is the target. With a remote whose default is unknown, Ready stays and makes no offer to open a pull request from the main workspace. Commits follow the branch, not the workspace.
- **Stage 2.** A plain background read keeps the last review threads of the same host, repository, number and branch. Kept folds, scroll positions and folder names are dropped when a workspace leaves the list, and the cached folder contents stay bounded on their own. `readTracking` covers every workspace a repo can list, with a test past 21.
- **Stage 3.** `facts` gains whether the pull request answer is current, whether the list is whole, whether a stamp is unreadable, the uncommitted and unpushed counts, and whether a worktree is nested inside. Each has a unit test. Copy branch name uses a new channel, `workspaces.copy-branch`, that takes only a workspace reference, so the stage also needs a security review.

## Stage 1, the diff in the centre

**1. Both lists, `src/renderer/changes/use-changes.ts` and `app-window.tsx`**
- Call `useChanges` once per view. Branch runs while a workspace is shown. Uncommitted runs while it is the picked view or while Files shows. The diff tab reads the list of the view it was opened from.
- Today's fallback to Uncommitted when there is no base keeps working. Proof, the `changes` and `files` journeys.

**2. Dots, new `src/renderer/changes/opened-files.ts`, its test and `change-list.tsx`**
- `type OpenedFiles = ReadonlyMap<string, ReadonlyMap<string, Mark>>`, place to path to the stamp and whether the file was shown as binary without line counts, where the place is `changesPlace(workspace, view)`.
- `markOpened(opened, place, file, binary): OpenedFiles` returns the same map when nothing changed. `isUnopened(opened, place, file, seenInFront): boolean`.
- A file is marked when its diff is in front and drawn with the listed stamp, which sentence answers such as binary count as. Places whose workspace is gone are dropped.
- The row gains a 5px square in `fg`, and its accessible name ends with "not opened since it last changed".

**3. The diff tab, new `src/renderer/changes/diff-pane.tsx`, `changes-view.tsx`, `session-tabs.tsx`, `sessions-pane.tsx` and `app-window.tsx`**
- `interface OpenDiff { workspace: WorkspaceRef; view: ChangesView; path: string; index: number }`, one per workspace, in memory. `index` is the open file's last place in its list, which `useReview` keeps up to date.
- `CentreFiles` gains `diff: { path: string; front: boolean; onActivate: () => void; onClose: () => void } | null`. The tab follows the file tabs, with test ids `diff-tab` and `diff-tab-close`, and its panel is `diff-tab-panel`. What is in front is a session, a file or the diff, never two of them.
- The header holds the path, the counts, Side by side and Inline where both fit, the key hints and the readout. A caret move that is not N or P, such as an arrow key or a click, clears the readout.
- A row press opens the file and keeps focus on its row. J and K open the next or previous file from the list or the diff, and stop at the ends. N and P still step from both.
- A file that left the list says "This file has no changes to show any more." and keeps its tab.
- Opening a diff leaves the repo view. Focus the terminal, Send to Claude Code and focusing a session all bring the session to the front, as they do with a file.
- Proof, the `changes` journey opens two files in the one tab, steps both ways, returns to the session, and sees a dot clear and return after a change on disk.

**4. Docs and review** Specs 006 and 015, `SATELLITE.md`, `DESIGN.md`, `ARCHITECTURE.md` and skill `satellite-verify`. Then proof, the independent review and the pull request.

## Stage 2, the panels, finished

**5. Commits, new `src/main/changes/commit-list.ts` and its tests, `changes-handlers.ts` and `bridge-contract.ts`**
- `changes.list` gains `commits: { entries: { oid, subject }[], more: boolean } | null`. It is null in Uncommitted and when the read fails. At most 50 entries, subjects cut at 200 characters and the same short names Ready uses.
- `readCommits(folder, head, fork, signal)` reads `fork..head`, or the last ten on the default branch or when there is no fork. The result is cached by folder, head and start, at most 32 of them.
- The read is plumbing (`rev-list`), bounded in time, output and count, with lazy fetch off as every git run has. Real git tests prove that a configured signing program, mailmap and pager never run, and that hostile subjects parse.

**6. Panels, `rail.tsx`, new `src/renderer/rail/panel.tsx` and `rail-panels.ts` with its test**
- `type PanelId = "ready" | "changes" | "worktrees" | "running" | "commits" | "files"`, always in that order.
- `openByDefault(main: boolean, changed: boolean): ReadonlySet<PanelId>`. Each workspace starts from its defaults once its lists are known, then keeps its folds and scroll position in memory. `showPanel(id)` replaces `openRail(view)`. It shows the rail, opens the panel, scrolls to it and moves focus to its header only when a person asked for it from a command.
- Header test ids are `panel-<id>` and bodies `panel-<id>-body`, with `aria-expanded` and `aria-controls`. Headers stick to the top of the one scroll area. The lists inside lose their own scrolling.
- The folded rail is one button, `rail-open`. The `files.show`, `changes.show`, `pull-request.show` and `processes.show` commands call `showPanel`. The guide keeps its `views` anchor, with "The panels here show" in place of the tab names.

**7. What each panel holds, `ready-view.tsx`, `changes-view.tsx`, `files-view.tsx`, new `worktrees-panel.tsx` and `commits-panel.tsx`, and `processes-popover.tsx` as `running-panel.tsx`**
- Ready shows its card's title and pixel in its header, loses its commit list, and is absent on a default or target branch. Its review threads load while the panel is open in a shown rail. Merge on GitHub stays in the panel until stage 3.
- `changeTotals(list: ChangesList | undefined): { added: number; removed: number } | null`, null for anything but a whole list, in `change-totals.ts`. Changes is absent only when both lists are whole and empty, so while it might be, both are read. Files are grouped by folder in path order, so J and K still follow the order on screen.
- Worktrees takes the groups the sidebar uses and adds no read. `worktreeWords(workspace): string` leaves out every unknown part. A nested workspace's rail starts with the button `rail-holder`.
- Running keeps its rows and Stop. Its one second timer runs only while it is open. The problem from a failed Stop keeps the panel until it clears. Focus moves to the next panel's header when the last process ends.
- Files fills its panel with the tree, and an open file still shows with the rail or the panel closed.
- Proof, the `changes`, `files`, `processes`, `projects`, `pull-request`, `frame` and `guide` journeys from the panels, and scenario `nested-worktrees`.

**8. Docs and review** Specs 002, 006, 007, 008, 009, 010 and 015, the 015 mockup, `BRAND.html` and the docs stage 1 names. Then as task 4.

## Stage 3, the main bar

**9. The next step, new `src/renderer/projects/next-step.ts` and its test**
- `nextStep(facts): NextStep | null`, with kinds `archive`, `failed`, `blocked`, `review` and `merge`. Their labels are Archive, See what failed, See what blocks, Review changes and Merge on GitHub, and the first that applies wins.
- `facts` holds `sessions`, each with its status and whether its hooks are off, then `nestedAlone`, `archivable`, `merged`, `needs`, `unopened` and `clear`.
- Any working or asking session, or one with its hooks off, gives null. `nestedAlone` allows only `failed` and `blocked`. When both apply, `failed` wins. A Branch list that is unknown or cut short gives no `merge`, since an unopened file could be missing from it.

**10. The bar and its menu, `workspace-header.tsx`, new `workspace-menu.tsx` and `app-window.tsx`**
- Name, branch and readouts as spec 011 says, with test ids `header-changes`, `header-pull-request`, `header-processes` and `next-step`. The menu button is `workspace-menu` and is built on the Base UI menu already installed.
- The menu holds Copy branch name, the base and counts as text, Archive, then Remove this repo. Archive and Remove this repo run their commands. Copying uses the channel settled above.
- Ready's own button becomes Open on GitHub in every state.
- Proof, the unit tests, the `frame`, `workspaces`, `projects` and `pull-request` journeys, and the bar at 960 wide with long names.

**11. Docs, cleanup and review** Specs 003, 008, 011 and 015 and the remaining docs, with nothing left under Next that shipped and this file deleted. Then as task 4.

## After the last merge

**12. Docs sync and cleanup**
- Read every doc at the root, every spec and the index, the mockup, `BRAND.html` and every skill against the code on `main`. Fix what is wrong in a docs pull request, or record that nothing was. This covers the Send lines removal too.
- Check the full run on `main` after every merge.
- Remove the worktrees of merged work once each is clean, at its merged head and unused, and leave any cleanup a guard asks about for the summary. Bring the main checkout up to date only if it is clean. Check that no Electron process is left from this work.
