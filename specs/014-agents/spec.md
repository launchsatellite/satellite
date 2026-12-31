# 014 Agents

Status **Done** · Depends on **004, 005, 015**

## Why

With agents running in several projects at once, the sidebar shows each workspace's most urgent pixel and Inbox shows only what needs you. Nothing answered the simple question of what every agent is doing right now. Agents lists every session in every project in one place, and one key opens the one you pick. Reading is half the job, though. With agents in several projects you also want to drive them side by side. The Board shows every agent of every project as live tiles you arrange and size yourself, and a filter by project narrows List and Board to the projects you care about right now.

## Scope

- An Agents row at the foot of the sidebar, with the `agents` icon, and the command Show every agent on Cmd+G, or Ctrl+Shift+G on Windows and Linux, which opens Agents as a page in the centre and closes it again.
- It lists every open session tab across all projects, grouped by project in sidebar order when it shows more than one, and otherwise grouped Needs you, Nothing blocks, Working, Running, Done, and Idle or stopped, so a stopped tab still has its row. A session waiting on its pull request, failed checks, changes asked for or conflicts, sits under Needs you, and one whose pull request is open with nothing blocking its merge under Nothing blocks, unless it works or is a custom agent that runs without reporting. Running holds the custom agents that report no status ([017](../017-agent-choice/spec.md)), so theirs can't be seen. A finished turn stays under Done until its workspace is seen, as its sidebar row does ([002](../002-shell-and-projects/spec.md)), and then reads Idle.
- A row is the status pixel, the workspace's name with its project and the session's name under it, with the parent folder when two project names read the same, the state in words, with why a session stopped when it knows, such as Hit a usage limit or Stopped unexpectedly, the pull request's number or No PR, and how long it has been in that state. A row says only what Claude Code's hooks, the status reports of Codex, Grok Build and a custom agent that prints them ([017](../017-agent-choice/spec.md)) and gh say, and for a custom agent that reports nothing only whether it runs, and Satellite never reads a session's screen.
- Needs you goes longest waiting first, every other group in sidebar order, and the list follows the sessions live.
- Enter or a click on a row opens its workspace on that session and puts focus in its terminal, as an Inbox item does. Escape goes back.
- With no session open anywhere it says No agent session is open in any project, and with a filter on and none in its projects, No agent session is open in what the filter shows.

### Filter by project

- Under the header a row of chips filters Agents by project. All comes first with every session counted, then one chip for the Deck ([022](../022-deck/spec.md)) and each project that has an agent session, in sidebar order, its 14px tile, its name, with the parent folder when two project names read the same, as on the List's project groups, its most urgent pixel when not idle and its session count. A project chosen in the filter keeps its chip while chosen, even with no session left.
- A click shows that project alone, and a click on the only chip on shows All again. Cmd click, or Ctrl click on Windows and Linux, adds or removes a project, and so does Cmd+Enter, or Ctrl+Enter, on a focused chip. All clears the filter. Removing a project drops it from the filter, and a filter left empty shows All. Chips are buttons that say whether they are on, reachable with the keyboard.
- The filter lasts the run and applies to List and Board alike. With exactly one project on, the header names it after Agents with its tile, as Agents / alpha, and a click on Agents there shows All, on List and Board alike. A new filter never opens with a tile filling the board.
- Show its agents in a project's menu in the sidebar opens Agents with that project alone, on whichever view was used last in the run. Show its agents in the command menu does the same for the selected workspace's project, and so does the project in the header of Project settings and New workspace.

### Board

- The header of Agents ends with a segmented control, List and Board. Show every agent opens whichever was used last in the run, List at first, and closes it again.
- Each agent session the filter shows, the plain terminal left out, is a live tile with a header of its pixel, its project's tile and name in `dim` unless one project alone shows, the workspace and the session. The header says Agents and how many sessions in how many projects, or the one project and its sessions, then Even out and the segmented control. The rail folds to one button and opens for the focused tile.
- Tiles sit in columns, each column a stack. Each filter keeps its own arrangement for the run. The first time Board shows a filter in a run it lays out every session it shows evenly, with as many columns as gives the tiles the shape closest to a terminal's. A session opened later waits in the strip and a closed one leaves its room to its neighbours, so nothing on the board moves by itself. Even out gives every tile on the board the same room again.
- Between two columns and between two tiles of a column sits a 6px divider. Dragging it moves the room between its two neighbours, and while it moves every tile shows its size in columns and rows as a readout in its header. Double-clicking it shares the room evenly, and with focus the arrow keys move it, Home and End share evenly too. No tile goes under 160 by 96 pixels.
- A tile too small to draw its agent, under 30 columns or 8 rows, hides its terminal and shows the session's state, its pixel, its state in words, its place and its session, and the sentence Grow the tile to see the terminal. The session keeps running at its last size and draws again as soon as the tile grows.
- Every agent session the filter shows that is not on the board is a cell in the strip at the right, 230px wide, headed Not on the board with its count and a plus that puts every session on the board, evened out. Needs you goes first, longest waiting first, then sidebar order. A cell's click or Enter swaps it with the focused tile. A tile's minus, shown on hover, on focus and on the focused tile, moves it to the strip. The strip shows only while it holds a session.
- Cmd+1 to 9 focus the tiles in place order, columns first, then the strip's cells, which swap with the focused tile. Cmd+Enter fills the board with the focused tile and brings the others back. Changing the filter starts and restarts nothing, since tiles it hides keep their terminals in the stage, hidden.
- Dragging a tile's header, or a strip cell, onto a tile swaps the two when dropped on its middle and splits its room when dropped within a quarter of an edge, putting the dragged one beside, above or below it, as long as every tile keeps 160 by 96, and otherwise swaps. Dropped on the strip, or while every session is on the board on a target saying Drop here to move it to the strip that shows in the board's bottom right corner during the drag, a tile leaves the board, and Escape drops nothing. The target looks like a file drop, a dashed `accent` edge over the half or whole it would take, with one label that says what happens.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| A page in the centre, grouped by what you do next | A palette mode, like Commands and the switcher | With several agents running it is the home screen, and a page has room for the state, the pull request and the time that a palette row has not. |
| Every session, stopped ones included | Only sessions that are running | A stopped tab is still open in its workspace, and the list should match the tabs. |
| Done means not yet seen | Done for every finished turn until the next prompt | The page answers what to look at, and a turn the user already saw asks nothing more than an idle session does. |
| Board inside Agents, as a second view | A separate page or a project view of every project in the sidebar | Both answer what every agent is doing, one to read and one to drive, and one place keeps one key. |
| One Agents page with a filter by project | A separate view for each project, opened from its name | One surface in one place answers both questions, every agent or one project's, and the sidebar's biggest target no longer navigates away to a second layout of the same terminals. |
| An arrangement for each filter | One arrangement for all, with filtered tiles left out of it | Switching to a project and back should find each board as your hands left it, never squeezed or reshuffled by the other. |
| An Inbox item outside the filter leaves the Board for its workspace | Widening the filter by itself | The filter is the person's choice, and the workspace view shows the session just as well. |
| Columns of stacked tiles, sized by dividers | Fixed grids of one, two or four, or a free tree of splits | Fixed grids stop at four and a free tree is harder to read and to drag in. Columns hold any number, resize in one direction at a time and match how the terminals reflow. |
| A tile too small shows its state | Squeezing the terminal, or refusing to shrink | A squeezed agent redraws broken and a hard floor stops people fitting many agents. The state card says the same as a strip cell until the tile grows. |
| Tiles placed absolutely in the one stage the terminals already live in | A layout library of nested panels | Moving a terminal to another parent element would restart its renderer. A small pure layout keeps every terminal where it is and is all the board needs. |
| New sessions wait in the strip and nothing moves by itself | New sessions and needs you swapping onto the board | The board stays where your hands put it, and the strip and the sidebar already say what needs you. |
| The arrangement and the filter last the run | Saving them across launches | Sessions get new identities each launch, so a saved layout would point at nothing. |

## Not in scope

Starting, stopping or answering a session from the list or the board's chrome. Those stay in the session's own terminal. Plain terminals on the board. Moving a tile between places with the keyboard, beyond swapping in from the strip.

## Acceptance

A Satellite feature is accepted on macOS, Windows and Linux.

- [x] The Agents row and Show every agent open the page, with each open session grouped by its state when one project shows and by its project when several do. Proof, scenario `fresh-repo` in light and dark after a workspace started its session, the agent in the real window with scenario `needs-permission`, sessions in alpha and beta read as Working and Idle in light and dark, and the `inbox` journey, which finds alpha as Needs you in Agents.
- [x] A turn that finished in a workspace not on screen reads Done until that workspace is opened, then Idle. Proof, the `inbox` journey.
- [x] Choosing a row opens its workspace on that session with focus in its terminal. Proof, the `inbox` journey, where Enter on alpha under Needs you in Agents selects alpha with the keys in its terminal.
- [x] Board shows the agent sessions of every project as live tiles, evened out the first time, with the strip for the rest. Proof, the `agents-filter` journey switching Agents to Board, and screenshots in light and dark.
- [x] Dragging a divider resizes its two neighbours, shows each tile's size while it moves, and a tile under 30 by 8 shows its state. Proof, `board-layout.test.ts` and a run in the real window.
- [x] Moving a tile to the strip, putting it back, swapping and splitting by dropping all keep every terminal running without a restart. Proof, `board-layout.test.ts` and a run in the real window that types into a moved tile.
- [x] The filter row counts every session and each project's, a click shows one project alone and names it in the header, Cmd or Ctrl click adds and removes one, and All clears, on List and Board alike, with the List grouped by project while several show. Proof, the `agents-filter` journey and screenshots in light and dark.
- [x] Each filter keeps its own Board arrangement, the strip holds only the sessions the filter shows, and typing reaches a tile after the filter changed with no session started or ended. Proof, the `agents-filter` journey.
- [x] Show its agents in a project's menu and in the command menu open Agents with that project alone. Proof, the `agents-filter` journey.
