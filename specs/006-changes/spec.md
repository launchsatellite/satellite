# 006 Changes

Status **Done** · Depends on **003**

## Why

Reviewing what an agent did is the user's main job. Changes shows the work of a workspace as diffs, live, without a trip to another tool.

## Scope

- Two views. Uncommitted shows what differs from the last commit, including untracked files. Branch shows everything the workspace changed against its base branch.
- A file list with Git letters and added and removed line counts. No file opens by itself.
- A file picked in the list opens in one diff tab per workspace, in the centre after the session and file tabs, and the next file reuses it. Its header holds the path, the counts, the layout control, the review keys and the readout. The tab keeps the view it was opened from, whichever view Changes shows. Picking a session's tab, sending a request to Claude Code or focusing the terminal returns to the session, and so does starting one. Closing a session leaves a file or the diff in front. Opening a file leaves the repo view and closes a page, except while a workspace is being created. The tab lives in memory, so a restart does not restore it.
- A file that leaves a fresh, whole list says so in its tab, which stays. A list that leaves files out says it cannot tell.
- A list read before shows at once. A diff not already read waits for a fresh list of that view, and when that list fails the tab says why. A list that fails later is no longer fresh until one is read again. One view's diff never shows under the other view's counts. The conflict banner and its command wait for a fresh list too.
- A dot marks a listed file not opened since its stamp last changed. It clears once the diff is in front, the window is visible and the final answer for that stamp is on screen, a sentence such as the one for a binary file included. Loading, a failed read and one to be tried again do not clear it. A change made after that, while the diff stays in front of a visible window, brings no dot, and one made out of sight does. A file that was only touched gets its dot back, and one whose stamp could not be read always shows it, as a submodule and a nested repository do. Staging, unstaging or committing the same bytes brings no dot back, unless it changes the letter or the counts of a tracked file seen only as a sentence, as a clean filter in the repository's own config can. A change to line-ending rules alone brings no dot either, while a diff on screen is read again when its listed details change, such as its counts or old name. A file seen only as binary, as a mode change or as a tracked link gets its dot back when its counts change. A change of counts that comes while Git starts or stops tracking the file does not bring it back, so for such a file that one change can go unmarked if it was edited while a list was being read. So can an edit that leaves its letter and its counts the same, such as a staged link replaced by a file of as many lines while a list is being read. Either gap lasts until the file changes again. Only a file list whose read started after the diff came to the front can keep the dot away for that visit. Dots live in memory per workspace, view and file, so a restart marks every file again.
- A worktree of the same repo inside the folder is left out of the list and of the sidebar's count, even when git does not ignore it, once Satellite has checked, from the links both hold to each other, that it belongs to this repo. An unrelated repository still shows, even in the place of a worktree git still lists, and so does anything Satellite cannot check, such as when the worktree list cannot be read, the check takes too long, or git recorded a folder's name in another case than it has on disk. Archive's checks see both.
- Diffs are read-only, side by side or inline, with syntax highlighting, and inline whenever the tab is too narrow for two sides, with the control for it only where both fit and the file has two sides.
- The Branch view names the base it compares against, and the workspace header shows the branch and how far it is ahead of and behind its remote.
- The view refreshes when files change on disk and when a session finishes a turn.
- When the base branch has moved and files conflict, a banner says so and offers Send to Claude Code with a request to update from the base branch.
- Large and binary files show a sentence instead of a diff.
- Review by keyboard. While the keyboard is in the file list or the diff, J and K open the next and previous file of the view they are pressed in and N and P move the diff to the next and previous change, in Branch and Uncommitted alike. Opening a file from the list keeps the keyboard on its row. The arrow keys, Home and End move between rows, and Enter, Space or a click opens one. The diff's header shows the four keys where they fit, and which change of how many the diff stands on until the caret moves any other way or the diff changes. Staging a new text file's same bytes keeps it. A screen reader hears where each press landed. Once the open file has left the list, J and K open the nearest files still listed after and before it, and each workspace keeps its own place. Tab returns to the row that last held focus, and a press outside the diff tab never has its focus pulled back.
- Changes is a panel of the rail ([015](../015-layout/spec.md)) and holds the list. Its header shows its file count and the lines added and removed in the files it lists. There is no total when the list is cut short or a listed text file has no count. Binary files, submodules and nested repositories add none.
- Files are grouped by folder, top level files first and then each folder in path order, so a folder's own files come before its subfolders. The arrow keys, J and K follow that same order.
- The panel is absent only when both views are known to be whole and empty. Where the main workspace is itself the base, Uncommitted alone decides. Any other missing base keeps the panel, which opens on Uncommitted while Branch says why it has nothing to compare. The conflict banner sits at the top of the list, so it shows only with the panel.
- A Commits panel lists the branch's commits since its base, or the last ten on the default branch or without a known base, at most 50 and saying when there are more, each with its short name and subject. It follows the branch, not the workspace, and works without a pull request. It is one bounded local read that never fetches, checks a signature or runs a program the repository names, and subjects draw as untrusted text. When the commits cannot be read, the panel stays and says so.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| Review only | Stage, commit, discard, push and pull controls | Agents write. One prepared request replaces each of those controls. |
| J and K for files, N and P for changes, plain keys heard only inside the list and the diff | Window shortcuts with Cmd or Ctrl+Shift, Alt keys, brackets | J and K are the list motion developers already use for down and up, and N and P the next and previous chunk of code review tools and diff modes. A plain key in a read-only list or diff types nothing, never reaches Claude Code, which holds the terminal, and collides with no window shortcut, which always holds Cmd or Ctrl. Brackets and Alt need AltGr on many layouts. |
| Stop at the first and last file and change | Wrap around | The list's arrow keys already stop at its ends, and a wrap jumps back to the top unseen, so a held key would hide that the review reached its end. The readout and the spoken position say 6 of 6. |
| Move from the caret on the side that holds it, and from the top in a diff not yet clicked or stepped through | Remember the last change reached | A click in the diff moves where N and P start, as a reviewer expects. |
| One diff tab in the centre, reused by the next file | The diff under the list in the rail, a tab per file | The rail is too narrow to read code, and a tab per file would bury the sessions. |
| The keys and the readout in the diff's header | A footer under the diff, tooltips only | The header belongs to the diff and has room in the centre, and a tooltip shows only on hover or focus. |
| Arrow keys only move between rows | Opening each file the arrows pass | Opening a file covers the session, so it takes a press. J and K are the keys that open as they go. |
| A dot that says not opened since it last changed | Reviewed or approved marks, a diff for each turn | Opening a file is not a review. A diff for each turn needs snapshots in the repository, and turns in one folder overlap. |
| The stamp Changes already reads, kept in memory | A hook, a commit, a snapshot or a saved file | It needs no new read and writes nothing. |
| Prove a worktree is this repo's by comparing the links it and the repo hold | Run git inside it, open the paths those links name | A repository put in a worktree's place can stall git, and a path it names can reach a network share. |
| Files grouped by folder in one fixed order | A collapsible tree, plain path order | A folder is named once, so a narrow row keeps its file name. Plain path order can put a subfolder between a folder's own files and split the group. |
| Commits read with `rev-list` from the repository itself | `git log`, the pull request's list | `git log` follows the repository's own settings and can run the program they name for signatures. A pull request's list needs a pull request. |
| Copy lines from the diff and paste them into the prompt | A button and a key that type a reference to the selected lines | People who need a few lines copy and paste them into the prompt, so a button, a command and a shortcut for it are not worth their place. |

## Not in scope

Review threads on diff lines, which GitHub shows. Conflicts show only as the banner in Changes, and the inbox does not list them.

## Acceptance

- [x] An edited, an added, a deleted and a renamed file each appear with the right letter and diff. Proof, scenario `mixed-changes` and unit tests on the status parser.
- [x] Branch shows commits and uncommitted work against the base in one list. Proof, the same scenario.
- [x] A file changed on disk updates the list without any action. Proof, journey `changes`.
- [x] A base branch that conflicts shows the banner and the request lands in the prompt. Proof, scenario `conflict-with-base`.
- [x] A file name with spaces, quotes or unicode is listed and opened correctly. Proof, unit tests.
- [x] J, K, N and P open the next and previous file, step through a file's six changes and stop at the last, scroll the change into view, and work from the list and the diff alike. Proof, journey `changes` and unit tests on finding the next change, reading the keys and finding the next file, one that left the list included.
- [x] A binary file and a very large file show a sentence and never freeze the window. Proof, `src/main/changes/file-sides.test.ts` for telling them apart, large past the byte or the line limit and binary for a NUL in the first 8000 bytes. The `files` journey shows the too large and binary sentences in the Files viewer, not in the diff.
- [x] Two files open in the one diff tab, a session's tab returns to the session, and the readout clears on a click. Proof, journey `changes`.
- [x] A dot clears once its diff is drawn, returns after a change made behind the session and clears again in front. A stamp that could not be read, a submodule and a nested repository never count as opened. Staging or committing the same bytes past the line count budget brings none back, and a binary file that gains line counts, or a mode change or tracked link whose counts change, does. Proof, journey `changes`, `opened-files.test.ts` and `change-list.test.ts`.
- [x] A file that left the list says so and keeps its tab, a row pressed on the Agents page closes the page, and Delete closes the tab. Proof, a driver run on `mixed-changes`.
- [x] A nested worktree that is not ignored stays out of the list and the count while an unrelated repository shows, also in the place of a worktree git still lists, and the status Archive reads holds both. A copied worktree, a link naming a path outside the repo's git folder and a check that runs out of time hide nothing, and a path outside is never touched. Proof, real git in `own-worktrees.test.ts`, `change-list.test.ts` and `changed-files.test.ts`.
- [x] The diff tab reads well in light, dark and Dracula, 1440 and 1024 wide. Proof, by eye on `mixed-changes`, a text diff, an added and a binary file, a long path, dots and an empty list, with side by side and inline at 1440 and inline at 1024.
- [x] Changes shows its file count and total lines, hides a total it cannot know, and is absent only when both lists are whole and empty. Proof, `change-totals.test.ts` and scenarios `mixed-changes` and `nested-worktrees` by eye.
- [x] Rows, the arrow keys, J and K share one folder order, also from an open file that left the list. Proof, `folder-order.test.ts`, `review-keys.test.ts` and journey `changes`.
- [x] The Commits panel lists a branch's commits without a pull request. A repository's signing program, pager, mailmap, external diff and file system monitor never run, and hostile subjects still parse. Proof, real git in `commit-list.test.ts`, which also shows that `git log` would run the signing program, and journey `changes`.
