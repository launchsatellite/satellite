# 006 Changes

Status **Done** · Depends on **003**

## Why

Reviewing what an agent did is the user's main job. Changes shows the work of a workspace as diffs, live, without a trip to another tool.

## Scope

- Two views. Uncommitted shows what differs from the last commit, including untracked files. Branch shows everything the workspace changed against its base branch.
- A file list with Git letters and added and removed line counts, and the diff of the selected file under it.
- Diffs are read-only, side by side or inline, with syntax highlighting, and inline whenever the rail is too narrow for two sides.
- The Branch view names the base it compares against, and the workspace header shows the branch and how far it is ahead of and behind its remote.
- The view refreshes when files change on disk and when a session finishes a turn.
- When the base branch has moved and files conflict, a banner says so and offers Send to Claude Code with a request to update from the base branch.
- Selecting lines in a diff and pressing one key sends a reference to those lines into the Claude Code prompt.
- Large and binary files show a sentence instead of a diff.
- Review by keyboard. While the keyboard is in the file list or the diff, J and K select the next and previous file and N and P move the diff to the next and previous change, in Branch and Uncommitted alike. The footer shows the four keys and which change of how many the diff stands on, and a screen reader hears where each press landed.
- Changes is the first tab of the rail, the list above the selected file's diff. Send lines keeps Cmd+L, and the conflict banner sits at the top of the list.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| Review only | Stage, commit, discard, push and pull controls | Agents write. One prepared request replaces each of those controls. |
| J and K for files, N and P for changes, plain keys heard only inside the list and the diff | Window shortcuts with Cmd or Ctrl+Shift, Alt keys, brackets | J and K are the list motion developers already use for down and up, and N and P the next and previous chunk of code review tools and diff modes. A plain key in a read-only list or diff types nothing, never reaches Claude Code, which holds the terminal, and collides with no window shortcut, which always holds Cmd or Ctrl. Brackets and Alt need AltGr on many layouts. |
| Stop at the first and last file and change | Wrap around | The list's arrow keys already stop at its ends, and a wrap jumps back to the top unseen, so a held key would hide that the review reached its end. The readout and the spoken position say 6 of 6. |
| Move from the caret on the side that holds it, and from the top in a diff not yet clicked or stepped through | Remember the last change reached | A click in the diff moves where N and P start, as a reviewer expects. |
| A short hint and a readout in the footer beside Send lines | A row in the header, tooltips only | The header already holds the view switch and the base, and a tooltip shows only on hover or focus, while the footer has room and already holds a key hint. |

## Not in scope

Review threads on diff lines, which GitHub shows. Conflicts show only as the banner in Changes, and the inbox does not list them.

## Acceptance

- [x] An edited, an added, a deleted and a renamed file each appear with the right letter and diff. Proof, scenario `mixed-changes` and unit tests on the status parser.
- [x] Branch shows commits and uncommitted work against the base in one list. Proof, the same scenario.
- [x] A file changed on disk updates the list without any action. Proof, journey `changes`.
- [x] A base branch that conflicts shows the banner and the request lands in the prompt. Proof, scenario `conflict-with-base`.
- [x] Selected lines arrive in the prompt as a reference to the file and lines. Proof, the driver.
- [x] A file name with spaces, quotes or unicode is listed and opened correctly. Proof, unit tests.
- [x] J, K, N and P select the next and previous file, step through a file's six changes and stop at the last, scroll the change into view, and work from the list and the diff alike. Proof, journey `changes` and unit tests on finding the next change and reading the keys.
- [x] A binary file and a very large file show a sentence and never freeze the window. Proof, `src/main/changes/file-sides.test.ts` for telling them apart, large past the byte or the line limit and binary for a NUL in the first 8000 bytes. The `files` journey shows the too large and binary sentences in the Files viewer, not in the diff.

## Next

- The diff moves out of the rail. A file picked in Changes opens in one diff tab per workspace, beside the sessions, which the next file reuses. It is side by side where there is room and keeps the Side by side and Inline control, and picking a session's tab returns to Claude Code. The tab is not restored after a restart, and opening one from the repo view leaves that view. A file that leaves the list says so in the tab. J and K open the next and previous file from the list and the diff alike, N and P keep stepping through changes, and their hints and readout move to the diff's header. Moving to a change any other way clears the readout.
- Changes becomes a panel with its file count and its lines added and removed in the header. Those lines count the files listed, and a list that is cut short shows no total. Files are grouped by folder. Branch and Uncommitted, the base and the conflict banner stay. The panel is absent only when both views are known to be empty.
- A dot marks a listed file not opened since its stamp last changed. Showing its diff in front clears it, and it returns when the file changes while its diff is not in front. The stamp is the one Changes already reads, so there is no hook, commit or snapshot. A file that was only touched, or whose stamp could not be read, gets its dot back. The dot says unopened, never unreviewed or approved. Dots live in memory per workspace, view and file, so a restart marks every file again and no file format changes. A diff for each turn is rejected, since it needs snapshots in the repository and turns in one folder overlap.
- A Commits panel lists the branch's commits since its base, or the last ten on a main workspace, at most 50, each with its short name and subject. A branch with no known base lists its last ten. It works without a pull request and replaces the commit list in Ready. It is one bounded, read-only local read that never fetches, checks a signature or runs a program the repository names, and subjects draw as untrusted text.
- Proof to come, the diff tab, its keys and the dots that clear and return in the `changes` journey, unit tests on the dot rule and on parsing commits, and real git with a repository that configures signature checks and a signing program that must never run.
