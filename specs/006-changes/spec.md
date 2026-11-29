# 006 Changes

Status **Done** · Depends on **003**

## Why

Reviewing what an agent did is the user's main job. Changes shows the work of a workspace as diffs, live, without a trip to another tool.

## Scope

- Two views. Uncommitted shows what differs from the last commit, including untracked files. Branch shows everything the workspace changed against its base branch.
- A file list with Git letters and added and removed line counts, and the diff of the selected file under it.
- A worktree of the same repo inside the folder is left out of the list and of the sidebar's count, even when git does not ignore it, once Satellite has checked, from the links both hold to each other, that it belongs to this repo. An unrelated repository still shows, even in the place of a worktree git still lists, and so does anything Satellite cannot check, such as when the worktree list cannot be read, the check takes too long, or git recorded a folder's name in another case than it has on disk. Archive's checks see both.
- Diffs are read-only, side by side or inline, with syntax highlighting, and inline whenever the rail is too narrow for two sides.
- The Branch view names the base it compares against, and the workspace header shows the branch and how far it is ahead of and behind its remote.
- The view refreshes when files change on disk and when a session finishes a turn.
- When the base branch has moved and files conflict, a banner says so and offers Send to Claude Code with a request to update from the base branch.
- Large and binary files show a sentence instead of a diff.
- Review by keyboard. While the keyboard is in the file list or the diff, J and K select the next and previous file and N and P move the diff to the next and previous change, in Branch and Uncommitted alike. The footer shows the four keys and which change of how many the diff stands on, and a screen reader hears where each press landed.
- Changes is the first tab of the rail, the list above the selected file's diff. The conflict banner sits at the top of the list.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| Review only | Stage, commit, discard, push and pull controls | Agents write. One prepared request replaces each of those controls. |
| J and K for files, N and P for changes, plain keys heard only inside the list and the diff | Window shortcuts with Cmd or Ctrl+Shift, Alt keys, brackets | J and K are the list motion developers already use for down and up, and N and P the next and previous chunk of code review tools and diff modes. A plain key in a read-only list or diff types nothing, never reaches Claude Code, which holds the terminal, and collides with no window shortcut, which always holds Cmd or Ctrl. Brackets and Alt need AltGr on many layouts. |
| Stop at the first and last file and change | Wrap around | The list's arrow keys already stop at its ends, and a wrap jumps back to the top unseen, so a held key would hide that the review reached its end. The readout and the spoken position say 6 of 6. |
| Move from the caret on the side that holds it, and from the top in a diff not yet clicked or stepped through | Remember the last change reached | A click in the diff moves where N and P start, as a reviewer expects. |
| Prove a worktree is this repo's by comparing the links it and the repo hold | Run git inside it, open the paths those links name | A repository put in a worktree's place can stall git, and a path it names can reach a network share. |
| A short hint and a readout in a footer that shows only while a file is listed | A row in the header, tooltips only | The header already holds the view switch and the base, and a tooltip shows only on hover or focus. |
| Copy lines from the diff and paste them into the prompt | A button and a key that type a reference to the selected lines | People who need a few lines copy and paste them into the prompt, so a button, a command and a shortcut for it are not worth their place. |

## Not in scope

Review threads on diff lines, which GitHub shows. Conflicts show only as the banner in Changes, and the inbox does not list them.

## Acceptance

- [x] An edited, an added, a deleted and a renamed file each appear with the right letter and diff. Proof, scenario `mixed-changes` and unit tests on the status parser.
- [x] Branch shows commits and uncommitted work against the base in one list. Proof, the same scenario.
- [x] A file changed on disk updates the list without any action. Proof, journey `changes`.
- [x] A base branch that conflicts shows the banner and the request lands in the prompt. Proof, scenario `conflict-with-base`.
- [x] A file name with spaces, quotes or unicode is listed and opened correctly. Proof, unit tests.
- [x] J, K, N and P select the next and previous file, step through a file's six changes and stop at the last, scroll the change into view, and work from the list and the diff alike. Proof, journey `changes` and unit tests on finding the next change and reading the keys.
- [x] A nested worktree that is not ignored stays out of the list and the count while an unrelated repository shows, also in the place of a worktree git still lists, and the status Archive reads holds both. A copied worktree, a link naming a path outside the repo's git folder and a check that runs out of time hide nothing, and a path outside is never touched. Proof, real git in `own-worktrees.test.ts`, `change-list.test.ts` and `changed-files.test.ts`.
- [x] A binary file and a very large file show a sentence and never freeze the window. Proof, `src/main/changes/file-sides.test.ts` for telling them apart, large past the byte or the line limit and binary for a NUL in the first 8000 bytes. The `files` journey shows the too large and binary sentences in the Files viewer, not in the diff.

## Next

- Open diff opens the full diff as a centre tab beside the sessions. Part of [015 Layout](../015-layout/spec.md).
