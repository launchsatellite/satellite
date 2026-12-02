# 015 Layout

Status **In progress** · Depends on **002 to 014**

## Why

The work happens in Claude Code, yet the window gives it a side column while the centre holds a file tree and a copy of GitHub. People who run several agents watch the agent all day, glance at what changed and ask one question of a pull request, what still blocks it. They also want every agent of a repository in view at once instead of switching between workspaces. Layout puts the agent in the centre, folds the repository views into a slim rail, and lets one click show every live agent of a repository.

## Scope

[mockup.html](mockup.html) draws every screen in dark and light, and BRAND.html shows it as chapter 12. Where the drawing and this spec differ, the spec wins.

Layout owns the frame of the window, the rail, the project view and the kit. Each feature it moved keeps its own spec, which describes it in its new place.

**Window**
- A new ground token `win` carries the sidebar and the rail. The centre is one raised surface on `bg` with a hairline, a 10px corner and 8px from the window edges.
- Columns are the sidebar at 252, the centre and the rail at 348. Both side columns resize within limits and hide, the sidebar on Cmd+B and the rail on Cmd+E, Ctrl+Shift+E on Windows and Linux. Under 1100px of window the rail folds to one button, and the window never goes under 960. Widths and hidden states come back after a restart. With the sidebar hidden, the centre header becomes the top row. On macOS it keeps 76px clear at its left for the traffic lights, and its empty space is the drag area. On Windows and Linux the window buttons sit wherever the system puts them, on the right or, on some Linux desktops, the left, and the top row they overlap, sidebar, rail or centre header, keeps its content inside the free area the system reports through `env(titlebar-area-*)`, so nothing sits under the buttons.

**Centre**
- The selected workspace shows a 48px header, the main bar ([011](../011-title-bar/spec.md)), then one tab strip holding its sessions and its terminal, then any file opened from the rail, then the one diff tab. One of them is in front at a time.
- Clicking a project's name opens the project view, while its chevron folds it. Every open session of that project is a live tile, so sessions that share a workspace show together. Tiles follow the sidebar's order, nested worktrees included, then each workspace's tab order. Focusing a tile selects its workspace and its session, and moving between tiles of one workspace leaves the rail as it is. Grid lays tiles out side by side and two by two while each keeps at least 64 columns and 24 rows. Otherwise Focus gives one tile the stage and lists the others in a 230px strip as state cells, needs you first. The focused tile has an ultraviolet edge, is named to screen readers and takes the typing. Cmd+1 to 9 focus a tile, Cmd+Enter makes the focused tile fill the centre and brings the view back, Ctrl+Shift with the same keys on Windows and Linux. Opening the project view starts nothing. Focusing a tile from its shortcut, going to what needs you or starting a session closes an open command menu, quick switcher or file finder, so typing never goes to a tile that isn't focused.

**Rail**
- The rail is one page about the selected workspace, or the focused tile in the project view, built from panels, so what changed, what blocks the merge and what runs read together.
- Panels keep one order, Ready, Changes, Worktrees, Running, Commits, Files. One with nothing to show is absent, and Files always shows. A panel that cannot read its data stays and says why. Specs 008, 006, 002, 009, 006 and 007 own what each holds.
- A panel's header is a button with its name, its count where it has one and one short summary, and folds it. The page scrolls as one, and the header of the panel being read stays at the top, so a long list folds from anywhere.
- Ready, Changes and Files start open. A main workspace with no changes starts with Worktrees, Commits and Files open. This is settled once, when the first answers arrive, and by the usual defaults when they cannot be read. A Changes panel that first appears later on such a workspace starts folded, and what is being read stays in place wherever the page is long enough to scroll.
- For the rest of the run each listed workspace keeps its folded panels, scroll position and open folders, at most 16 folders. Moving between workspaces shows a panel's last answer at once when it is known. A saved scroll position the page cannot reach within 2 seconds is given up, and any scroll, click, key or focus in the rail gives it up at once, so content that arrives later never moves the page to it.
- News never opens a folded panel. Pressing something that points at a panel does, from a readout in the header, an Inbox row or a command, and it also shows a hidden or folded rail. Only a command also moves focus to the panel's header.
- When a panel that holds focus goes, focus moves to the next panel's header. Opening a nested worktree from its panel moves focus to the Inside button, and that button moves it back to Worktrees.
- A nested worktree's rail starts with Inside and its workspace's name, a button that opens that workspace.
- Under 1100px of window, and in the project view, the rail folds to one button with a signal pixel while the workspace needs you, which opens the same page. With nothing open the rail is hidden and its commands wait, and the saved choice comes back with the next workspace.

**Pages and overlays**
- Anything with sections or forms is a page in the centre or, for Settings, the whole window. A page keeps a way back and lets a needs you through as a toast. In the centre its header has a back arrow at the left, after Show the sidebar when the sidebar is hidden, then says where you are, the project when the page is about one and the page's name. The project opens its project view. While a workspace is being made the project is plain text, Back is disabled and Escape stays on the page, and otherwise Escape goes back too, and shows in the tooltip of the way back, never inside the button.
- A dialog is only for one quick decision, archive, for one workspace or the merged ones, and remove a project with what would be lost, close a session or terminal, paste into a terminal or custom agent, save a custom agent, quit while work may still be running, open a link or a port, and the system's notice when the window stops working. The command menu is the one overlay a person summons, and it lists workspaces and commands together.

**Kit**
- Key hints are plain Geist Mono in `dim`, never boxed. Labels are sentence case. Chips carry state with a tinted edge and text. The segmented control is a sunken track with a raised choice. The kit adds the panel, the Ready card, the tile and the page.
- Shortcuts follow one rule, one key with Cmd on macOS and Ctrl+Shift on Windows and Linux, so Escape, Alt and plain Ctrl keys, apart from Ctrl+Comma for Settings on Windows and Linux, always reach what runs in the terminal.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| Claude Code in the centre | Repository views in the centre, agent on the right | The agent is what people watch all day, the repository is what they glance at. |
| Ready, what blocks the merge | The Pull request tab with Overview, Checks, Conversation and Files | Those sections copy a page GitHub draws better. Satellite answers the one question GitHub buries and links to the rest. |
| Nothing blocks the merge | Ready to merge, or a merge button | Green checks are not a review, so Satellite never calls a pull request safe and merging stays a person's decision on GitHub. |
| A project view of live tiles | Split two sessions, or a board of cards | Seeing and answering every agent of a repository at once is the need. Cards would mean reading terminal output, which Satellite never does. |
| A tile for every open session | Only each workspace's selected session, a second session picked by hand, or panes people arrange | Sessions that share a workspace would hide each other. Showing all of them needs no new control and no layout to manage. |
| Strip cells that show state | Shrunken live terminals | A terminal that resizes makes Claude Code redraw, and state is all a glance needs. |
| Pages for anything with sections or forms | Dialogs for Settings and New workspace | A page keeps the sidebar and needs you in view and gives the content room. |
| The request as Claude Code's first message | Typing it into the prompt for the person to send | They pressed Create and start with their own words, so sending it is what they asked for. Nothing from GitHub is ever added to it. |
| The request as Claude Code's positional prompt after `--` | Typing it through the terminal once Claude Code is ready | Claude Code documents `claude "<prompt>"` as starting an interactive session with it. Satellite finds only `claude.exe` or `claude.com` on Windows, never a `.cmd` shim, spawns with no shell anywhere and quotes the Windows command line itself, so no character is read as syntax. No hook says the prompt is drawn before the first request, so typing would race the trust question. A request of one word could name a subcommand such as `purge`, so a request needs two. |
| Go to what needs you on Cmd+J | Next review thread | Threads live on GitHub, and one key to whatever waits on you serves every workspace. |
| Cmd+E for the rail | Cmd+I | Ctrl+Shift+I opens the developer tools in an unpacked build on Windows and Linux, which is what the journeys run. |
| Stacked panels in one fixed order | Named tabs, two fixed halves, panels people reorder | Tabs show one view at a time, halves cramp both and still need tabs, and a fixed order keeps each panel where it was. |
| No search panel | Content search in the rail | The agent already searches, and the command menu finds workspaces and files. |
| Projects | Repos, Spaces, Orbits | It is what the project tile, Project settings and the code call it, Repos reads as only the git repository, and Spaces would blur with workspaces. |

## Not in scope

Merging from Satellite, renaming a workspace after it exists, a board, a browser, a chat interface, content search and notifications other than needs you.

## Acceptance

A Satellite feature is accepted on macOS, Windows and Linux, in light, dark and a curated theme. The acceptance of each moved feature lives in its own spec.

- [x] A workspace shows its sessions in the centre and its panels in the rail, and the rail and sidebar hide and fold at the widths above. Proof, scenarios `mixed-changes`, `pr-open` and `checks-failed` in light, dark and Dracula, `mixed-changes` at 1024 wide with the rail folded and open, and every journey run with the window opened at 1024 wide by a temporary change to `src/main/window/main-window.ts`.
- [x] Clicking a project shows every open session as a tile, two in one workspace included, Grid falls back to Focus when tiles would go under 64 by 24, typing reaches only the focused tile, Cmd+1 to 9 and Cmd+Enter work, and the rail stays as it is between tiles of one workspace. Proof, scenario `repo-view`, by eye for the rail, the `repo-view` journey and `tile-layout.test.ts` for the fallback.
- [x] A command opens its panel and focuses its header from a hidden and a folded rail, a nested worktree's rail leads back with Inside, and a folder stays open across workspaces. Proof, journeys `frame`, `projects` and `files`, and `rail-panels.test.ts` on the order and the defaults.
- [x] The header of the panel being read stays at the top, a list that grows above the row being read does not move it, a workspace's scroll position comes back, folding keeps focus on the header, and a Changes panel that appears later on main is folded. Proof, a driver run on `mixed-changes` with 100 files.
- [x] A first view stays at its top when Ready's answer comes last, a panel that appears above later does not move what is being read, a long panel folded partway down keeps its header in view, a focused row stays clear of that header, and a scroll position comes back even when the tree must be read again. Proof, driver runs on `dev-server` with 70 and 140 files and 18 worktrees, the first with `gh` slowed by a temporary change to its stand-in.
- [x] Escape, plain Ctrl keys and Alt reach Claude Code in a tile and in the single view. Proof, the `repo-view` journey for Escape, Ctrl+U and Alt+Left in a tile, the `sessions` journey for Escape on scenario `interrupts` and Ctrl+D on `session-endings` in the single view, and a driver run on `interrupts` whose stand-in received Alt+Left and Ctrl+U in the single view.
- [x] Six live sessions in the project view keep typing as responsive as one, and only visible tiles draw a terminal, on macOS. Proof, scenario `flood` with a timing check on macOS, as spec 004 records.
- [ ] The same six sessions stay as responsive on Windows and Linux. Proof, the same timing check on each system.
- [x] The only dialogs left are the ones listed, and a needs you arriving on a page shows as a toast. Proof, the users of the kit's `Dialog`, which are archive, for one workspace or the merged ones, remove a project, close a session or terminal, check pasted text and the link dialog, beside the native questions for quitting and saving a custom agent and the native notice that the window stopped, and scenario `needs-permission` with Settings opened while alpha's Claude Code turns to ask.
- [x] Project settings, New workspace and Agents have the back arrow and where you are at the left of their header, a hostile project name is written out and a long one shortens before the page's name at 960 wide, the project opens its project view by mouse and keyboard, and Escape goes back while the tooltip of the way back shows, Settings included. Proof, driver runs on `nested-worktrees` in light, dark and Dracula and on `title-bar` with both names.
- [x] DESIGN.md, SATELLITE.md and BRAND.html describe the shipped layout and kit. Proof, an independent review of the docs against the code in the last pull request.
