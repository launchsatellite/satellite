# 002 Shell and projects

Status **Done** · Depends on **001**

## Why

Work is spread over several repositories, each in its own editor window. Satellite holds them all in one window, so switching project is one click or one shortcut.

## Scope

- The three columns from `SATELLITE.md`, with the left and right columns resizable within limits and remembered.
- Add a project by choosing a folder or dropping one on the sidebar, or on the centre while no session shows there. The column that takes it lights up with Drop a folder to add it as a project. The folder must be a git repository. Satellite records its path and writes nothing into it.
- Every word the interface shows or reads out calls a project a project, the Projects group in the sidebar, Add a project, Remove this project, the start page, dialogs, toasts, notifications and accessible names. A repository is named only as the git repository a project's folder holds. Code names and test ids stay.
- The sidebar opens with Satellite's lockup at 17px, the Twin mark beside the wordmark, then New workspace as the primary button, one row that opens the command menu, Inbox, then every project by name with its main workspace, which is the project's own folder on its current branch, and Agents and Settings in its footer. Labels are sentence case.
- A project's chevron folds its workspaces for the rest of the run, and its name opens Agents filtered to that project ([014](../014-agents/spec.md)), its Board or its List, whichever was used last in the run. A folded project shows its most urgent pixel, needs you, then nothing blocks, working, done and running, and how many of its workspaces have a session.
- A worktree made outside Satellite whose folder sits inside another workspace's folder is nested one level under that workspace, `main` included, with its own pixel and the same readout as any row. A connector leads from the workspace's pixel to each one. Its tooltip starts with Inside and the workspace's name, and its accessible name says so after its own. The workspace's chevron folds them for the rest of the run, and folded it shows how many it hides and their most urgent pixel, ranked as in a folded project. The workspace open in the centre always keeps its row, which the Board has none of. Workspaces made in Satellite and worktrees anywhere else stay at the top level.
- A Worktrees panel in the rail ([015](../015-layout/spec.md)) lists the worktrees nested under the selected workspace, so work an agent handed out is followed from where it was handed out. It shows only when there are some.
  - Each row has its name, its pixel where it has one, its uncommitted files, its commits ahead of its upstream or, without one, the number not on a remote as far as the remote refs Git holds locally show, and its pull request's number with its state or checks. An unknown value is left out, never shown as zero. Rows keep the sidebar's order, the header says how many need you, and pressing a row opens that worktree.
  - Everything in it is already read for the sidebar, so it adds no git or `gh` read. The sidebar's one read of how far branches are ahead covers every workspace a project can list. It has no line totals, which would need a diff of every worktree.
  - A worktree with no session of its own shows no session state. Satellite cannot see an agent that works there from another session, so it never says working by a guess. Its pull request can still show that it needs you.
  - A worktree's changes and blockers never count in its workspace's Changes or Ready, since each is its own branch. The panel has no actions.
- A workspace row shows one readout, merged, Ready, its pull request number, running processes or commits ahead, in that order of precedence, with the rest in its tooltip and accessible name. Ready is a volt pixel and the word, shown while the workspace's open pull request has nothing blocking its merge by the rule of the Ready card ([008](../008-pull-request/spec.md)) and no session there needs you, and its tooltip adds nothing blocks the merge.
- A workspace row's pixel keeps a finished turn's done look until the user sees it, by opening that workspace or focusing any of its tiles on the Board, and then reads idle. A turn that finishes while its workspace is on screen, selected in the centre or one of its tiles focused, is seen at once, and a page over the centre, the Agents List, Settings or New workspace, hides it, while a tile focused on the Board shows it. Seen turns live in the interface only, so a restart starts with none and no file changes.
- Project settings ([018](../018-project-look/spec.md)) is a page in the centre that says how a project looks, where it is and what Satellite keeps for it. Its folder's whole path as text to select, with the home folder as `~`, its branch, its workspaces in Satellite's worktrees and those made elsewhere, the folder in the Satellite home that holds them, its open sessions and, when its folder is missing or no longer a repository, that. An info button in the main bar opens it, missing folder included, and so do the one its sidebar row shows under the pointer or keyboard focus and the command menu. Nothing on it opens or copies the folder.
- Remove a project with Remove this project at the foot of that page or from the command menu, always after a question. Its sessions and terminals stop first, nothing new starts in it meanwhile, and it stays, with a sentence, unless every one is confirmed to have ended. It is only forgotten, the folder is untouched.
- Drag a project's row to put it anywhere in the list, or use Move this project up and Move this project down. The order is saved.
- Projects, the selected workspace and the column widths are restored on restart from `~/.satellite`.
- One command registry. Every action is registered once with a plain title, and the command menu, shortcuts and buttons all call it.
- The command menu on Cmd+K, or Ctrl+Shift+K on Windows and Linux, lists every command available at that moment, except the one that opens the menu, together with the workspaces of every project that isn't missing. The quick switcher jumps to any workspace in any project by typing part of its name.
- Light and dark, following the system, with a command to switch.
- A check for `git`, `gh` and `claude`, on the start page with no projects, from the command menu and in Settings. Each is checked for real, and each failing row shows what is wrong and the next step that fixes it, a command where one exists.
- The start page, in the centre whenever nothing is open, with the rail hidden. With no projects it welcomes, offers Add a project and says its folder can be dropped there, over one line once all three tools are ready or the full check as soon as one isn't. With projects it offers New workspace, Go to a workspace and Add a project, each with its shortcut, New workspace only while a project is there to take one.
- Removing a project leads to the start page, with focus on its first action unless something else holds it. From the command menu its About page stays open behind the question. Leaving the project while the removal runs keeps what was opened instead, and sessions in other projects keep running, even in a project inside the removed one's folder. New workspace moves to another project when the one it shows is removed, keeping the request, and gives way to the start page when none is left. A project that only goes missing stays chosen there, and nothing can be made in it until it is back.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| Project in every word the interface shows | Repos | It matches the project tile and Project settings, and the code already calls it a project. |
| Adding an existing folder as the one way in | Clone and create forms | Each is one line in any terminal and happens once per repository. |
| The centre takes a folder only while no session shows | The header and the gaps around a session taking one | A drop that just misses a session would add a project instead of reaching the prompt. |
| Plain JSON files in `~/.satellite`, validated on read | A database | Readable, small and enough for a list of paths and a few preferences. |
| Removing a project lives on its page and in the command menu | A button on the sidebar row and an item in the workspace's menu | It is rare, so it stays a step away from daily work. |
| The path as text to select | Copy path and Open in Finder buttons | Selecting copies it with no new power for the page. |
| The start page after removing a project, whatever was open before its page | Going back to the workspace that was open | One place to land every time, and that workspace is one click away with its sessions still running. |
| The start page lists the tools only when one isn't ready | The three rows every time | Adding a project is the one thing to do there, and a problem is the only news. |
| What is on screen when the removal ends decides, the project's page or its workspace | Comparing everything on screen with how it was before | Every way to move on already leaves the project, so nothing has to be listed. |
| A project's row leads with its tile, a glyph from its name on its hue or an image of the user's own ([018](../018-project-look/spec.md)) | Its name alone | With several projects open the names alone need reading, and the tile tells them apart at a glance. |
| A project stays until everything running in it is confirmed to have ended | Forgetting it first, or whatever the answer | The question says they stop first, and a process still running would lose its place in the window. |
| Removing a project stops only its own sessions and terminals | Everything inside its folder | A project inside that folder stays in Satellite, the question doesn't count its sessions, and no folder is deleted. |
| Removing always asks first | Asking only while something runs | One click on a row's small button should never forget a project by surprise. |
| The order is the order of `projects.json` | A separate order field | The list is already ordered, so moving a project changes no data format. |
| Ready as the row's readout, over the number | A volt workspace pixel, or a readout of its own beside the number | The pixel belongs to the sessions and a row has one readout, and the number stays in the tooltip, so Ready replaces it rather than adding a second. |
| Ready gives way to a session that needs you, not to one that works | Hiding Ready while a session works, as Agents files a working session under Working | Needs you is the one thing that outranks a mergeable pull request, while a working pixel beside Ready still tells the truth about both. |
| The word Ready in `dim` beside the volt pixel | Volt text | Volt text fails contrast on light grounds, and Ready is already the rail panel's name, so the row points at what it opens. |
| A folded project ranks nothing blocks below needs you and above working | Counting ready pull requests in its readout | The folded readout already shows one pixel and one count, so a ready pull request lights the pixel without a second number. |
| Done until seen, by opening the workspace or focusing any of its tiles | Done until the next prompt, or a separate unread marker | A finished turn is news only until someone looks, and the lilac pixel already says done, so seen turns go quiet with no new colour. |
| On screen means selected in the centre, or holding the focused tile on the Board, whether or not the window is in front | Waiting for the window to take focus, or counting every tile the Board shows | Satellite already notifies only for needs you, the workspace is right there when the user returns, and the focused tile is the one the user works in. |
| A nested worktree keeps its pixel and the colour of any workspace's name, on a connector from its workspace | A dimmed name, a pixel only while something happens there, a plain line beside the group | Without its pixel the name sits behind an empty gap and reads as indented too far, and a hairline is too faint to show which workspace it belongs to. |
| Nesting by where the folder is, worded Inside main | Recording which session made a worktree, or a `WorktreeCreate` hook | git does not say who made a worktree, that hook replaces Claude Code's own creation, and a folder's place holds after a restart with nothing saved. |
| One level of nesting, and the top level when the holder isn't listed | A tree as deep as the folders | Every worktree stays one fold away at most, and nothing is ever hidden by a guess. |
| Seen turns in memory | A stored list | Sessions end with the app, so what was seen of them has nothing to outlive, and no file format changes. |
| Tabs and tiles keep the session's own done look | Turning them idle once seen | They are what the user is looking at, so the session's real state is the honest thing to show there. |

## Not in scope

Worktree workspaces belong to spec 003. The agent pane belongs to spec 004.

## Acceptance

- [x] Adding a repository folder shows it in the sidebar, and it is still there after a restart. Proof, scenario `two-projects` and the `projects` journey, which adds alpha and beta and reads both back after a restart.
- [x] Adding a folder that is not a repository is refused with a sentence that says why. Proof, the same scenario and journey, refusing the plain folder `notes`, and `repository-check.test.ts` with real git, under a German locale too.
- [x] Removing a project leaves its folder byte for byte unchanged. Proof, the `projects` journey, which compares every file of alpha before adding it and after removing it.
- [x] Project settings shows where the project is, and removing from it asks first and then forgets the project. Proof, the `projects` journey, which opens the moved beta's page from its row, reads its path and removes it, and `project-list.test.ts` for the home folder as `~`.
- [x] A project stays recorded, and nothing starts or is made in it, until its sessions have stopped, and it stays when that can't be confirmed. Proof, `project-list.test.ts`, `workspace-handlers.test.ts` and a run of the built app removing a project whose stand-in ignores the hang-up, where the record left only once the process had.
- [x] Removing a project leaves the sessions of a project inside its folder running. Proof, `terminal-sessions.test.ts`, `project-list.test.ts` and a run of the built app with one project inside another.
- [x] New workspace never shows a removed project. Proof, the same run, pressing the New workspace shortcut during the removal, with another project left, with none, and with only a missing one, which can be used once its folder is back.
- [x] A project dragged or moved keeps its place after a restart. Proof, the `projects` journey, which runs Move this project down on alpha and finds beta above it after the restart, and a drag of beta above alpha through the driver, read back after a restart.
- [x] The sidebar opens with the lockup, its mark on the rows' icon edge, then New workspace, the command menu row, Inbox and Projects, with Agents and Settings at the foot. Proof, the agent looking at the real window in light, dark and Dracula at 1100 and 1600 wide.
- [x] Every word a person sees or hears says project, never repo. Proof, the strings in `src/renderer` and `src/main` and their tests.
- [x] A workspace row reads one readout and keeps the rest in its summary. Proof, the `workspaces` journey, which reads an uncommitted file in the row's summary after a restart.
- [x] Clicking a project's name opens Agents filtered to that project, and selecting a workspace leaves it. Proof, the `agents-filter` journey.
- [x] A folded project shows its most urgent pixel and its count of workspaces with a session. Proof, scenario `title-bar` with main asking for permission and its project folded, and scenario `pr-open` folded with alpha's pull request clear reading the volt pixel.
- [x] A worktree inside another workspace's folder is nested under it, one beside the repository is not, and a folded workspace counts what it hides, shows their most urgent pixel and keeps the selected row. Proof, scenario `nested-worktrees` in light and dark, with a nested session that needs you folded, then opened from Inbox, and long names in a 200px sidebar, the `projects` journey, where the worktree leads back to beta's main, `worktree-nesting.test.ts`, `workspace-groups.test.ts` and `project-list.test.ts` with real git.
- [x] The Worktrees panel lists the nested worktrees, opens one, and Inside leads back. The words leave out what is unknown, and a project's full list of workspaces is tracked. Proof, the `projects` journey, scenario `nested-worktrees` by eye, `worktree-words.test.ts` and real git in `branch-tracking.test.ts`.
- [x] A workspace whose open pull request has nothing blocking reads Ready in volt, never while its session needs you. Proof, scenario `pr-open` in light, dark and Dracula, and `row-readout.test.ts` on the precedence.
- [x] A turn that finishes in a workspace not on screen keeps its row done, in Agents too, until the workspace is opened, and a turn finishing on screen reads idle at once. Proof, the `inbox` journey, where alpha finishes while beta is shown, reads Done under Agents and turns idle once opened from there, the `sessions` journey, where alpha's row reads idle as its tab reads done, and `session-pixel.test.ts` on the seen rule.
- [x] A command found in the command menu runs from it. Proof, the `projects` journey, which runs Move this project down and Remove this project from the menu.
- [x] The command menu lists every command available at that moment except the one that opens it, and the workspaces of every project that isn't missing. Proof, a run of the built app in scenario `two-projects` that compared the open menu with the window's own command registry, with no project, with alpha selected beside beta, and again once beta's folder was moved away, which left only alpha's workspace listed.
- [x] The quick switcher reaches a workspace in another project. Proof, the driver, and the `projects` journey selecting alpha from the switcher after beta was added.
- [x] With `claude` missing or `gh` signed out, the check names the problem and the next step that fixes it. Proof, scenario `claude-missing` on the start page, scenario `not-signed-in` from the command menu, and `gh-auth.test.ts`.
- [x] With nothing open the start page shows with no rail, and removing a project leads there as Scope says. Proof, the `launch`, `frame` and `projects` journeys, the last removing alpha and then the last project. Focus, and the look in light, in dark and at 960 by 600, by the agent in the real window in scenario `two-projects`, also removing a project from its page while another project's workspace was open.
- [x] A corrupt state file never stops the app from starting. Proof, `json-file.test.ts` and `interface-file.test.ts` on the reader, and scenario `corrupt-state`, which starts with both files cut off and sets each aside.

## Next

- One key to step through the workspaces that read Ready, as Go to what needs you does for Inbox. Every window shortcut takes a letter on Cmd, or Ctrl+Shift, that the terminal and the diff must also leave alone, so the key is out of scope until a free one is chosen.
