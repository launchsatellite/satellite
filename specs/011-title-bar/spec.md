# 011 Title bar

Status **In progress** · Depends on **002, 003, 005**

## Why

A plain system title bar says only Satellite and spends a row that tells nobody anything. Letting each column's own top row be the title bar gives that height back to the agent, keeps the window draggable, and lets the sidebar step aside for a wide terminal or a long log.

## Scope

- No strip runs across the window. The sidebar and the rail start with a 44px top row on their own ground, the centre with its 48px header, and those rows are the title bar.
- The sidebar's top row keeps room for the traffic lights on macOS, given back in full screen, and ends with Hide the sidebar, an icon button on Cmd+B, or Ctrl+Shift+B on Windows and Linux, and a command in the command menu. Hidden gives its width to the centre, the choice comes back after a restart like the column widths, and focus that was in the sidebar moves to Show the sidebar. Focus the sidebar, Add a repo, a dropped folder and Show the guide show it first.
- With the sidebar hidden the workspace header is the top row. It starts with Show the sidebar and keeps 76px of the window clear for the traffic lights on macOS, and with nothing selected a bare row holds that button.
- The workspace header is the main bar, which says where you are, what matters and at most one next step. It is a row of its own above the tab strip and follows these rules.
  - It names the repo and the workspace, `satellite / fix-login` or `satellite / main`, drawn with the visible name rules, and the branch only when its name differs from the workspace's. The switcher stays on Cmd+P and in the command menu.
  - Readouts follow for the lines added and removed, the pull request and the running processes. Each shows only when it has something to say and opens its panel. The lines use the totals of the Branch view, whichever view Changes shows. When room runs out the branch goes first, then the lines, then the pull request shortens to its number, and nothing comes back as the bar narrows. The name, the pull request and the next step stay, and a name too long for its room is cut short.
  - The first of these that applies is the next step. Archive, once the pull request merged, only for a workspace made in Satellite that holds no other worktree. Once merged, nothing after it applies. See what failed, for failed checks, or See what blocks, for requested changes or conflicts, both opening Ready. Review changes, while a file in the Branch view has a dot, opening the first. Merge on GitHub, through the link dialog, once nothing blocks, the pull request has an `https` address and its head is the commit checked out, every listed file was opened, and the counts of uncommitted files and unpushed commits are both known to be zero.
  - A step that rests on the pull request needs a current answer for the branch checked out. Ready and the readout may keep the last one while `gh` cannot answer, but the bar never offers Archive, Merge on GitHub, See what failed or See what blocks from it, and one that says merged still ends the list. The readout never shows a pull request of another branch. No step shows before the first pull request answer, or while the list and the sidebar name different branches, so the button does not change as it arrives. A file whose stamp cannot be read never causes Review changes and holds back Merge on GitHub. A list that is unknown or cut short, a count of uncommitted files kept after git ran out of time or read before the list, and a head commit missing on either side hold it back too. After the list changes, or on the first visit to a workspace, it waits for the next status read, which comes soon after a change and otherwise with the sidebar's next refresh.
  - Where the main workspace is itself the base, so there is no Branch comparison, the lines and Review changes use Uncommitted while the rail reads it, and show nothing otherwise.
  - There is no step while a session there works or needs an answer, or while the hooks of one that has not stopped seem off. A nested worktree with no running session of its own offers only See what failed or See what blocks, since an agent may still be working there. No step types into Claude Code. Those requests stay beside each problem in Ready.
  - A menu button ends the bar, followed only by Show the rail while the rail is hidden. The menu holds Copy branch name, the base on one line, and on another how far the branch is ahead of and behind its remote, marked As of the last fetch, or how many commits are not on a remote as far as the remote refs Git holds locally show, Archive where it applies, and Remove this repo last, in the danger colour. Unknown parts are left out. Archive and Remove this repo keep their questions and checks, and focus returns to the menu button. When the repo's folder is missing, Remove this repo takes the menu's place in the bar.
- Copy branch name goes through a write-only bridge channel that takes a workspace, never text. The background process copies the branch git reports in that workspace's folder, only while the window is in front, and the channel never reads the clipboard. It refuses names with hidden characters, apart from the joiners and the emoji variation selector that visible names keep, and names with characters a shell acts on outside quotes. A copy that takes more than 2 seconds or that a newer one replaced writes nothing. A toast says what happened. A detached head or an unknown branch disables it.
- Needs you with its count, the command menu, New workspace and Settings live in the sidebar, as the Needs you group, the Search or run a command row, the primary New workspace button and Open settings in the footer, each running its existing command.
- Every top row is a drag area and every control in it is not, and it stops being one while a dialog or the command menu covers it. A double click on it does what the system does with a title bar.
- Windows and Linux hide the system title bar and draw the native window controls as a 44px overlay, coloured `win` with `fg2` symbols, following every theme change, on the right or, on some Linux desktops, the left. Every top row the controls overlap, sidebar, rail or centre header, keeps its content in the free area the window controls overlay's CSS variables report. Any other system keeps its native title bar above the page. A page that cannot learn its title bar still drags, keeps the room for the traffic lights and stays clear of the overlay.
- `window.frame` tells the page which of the three title bars it sits under and whether the window is in full screen, and the `window.frame` event says when that changes. The page asks again once it listens, so a change during load is never missed.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| The window controls overlay on Linux, as on Windows | The native title bar above the columns | Electron 45 documents `titleBarOverlay` and `setTitleBarOverlay` for Linux, with the overlay's colour, so the integrated strip works there as on Windows. Where the controls sit on a desktop that puts them on the left is checked by hand. |
| Overlay colours from the `win` and `fg2` tokens, kept beside the platform code and checked against `app.css` by a test | Colours the page sends over the bridge | Nothing the page says can paint the system's controls, and the test catches a token that drifts. |
| Top rows in each column | One 40px strip across the window | The strip spent a row on a title and a few buttons the sidebar already holds, and top rows give that height back to the agent. |
| The repo and workspace named once, in the workspace header | A name in a strip and again in the header | One place names where you are. |
| Ahead and behind in the menu, marked As of the last fetch | Counts always in the bar | Satellite fetches only when it creates a workspace, so a number always in view would look more current than it is. |
| One next step that opens something | A step that types into Claude Code, or several buttons | One step keeps the bar easy to read, and a request typed there would come without the problem it answers. |
| The bar above the tab strip | One row for both | One row would not fit both at 960px. |
| A channel that takes a workspace and copies its branch | Clipboard access for the page, or a channel that takes text | Through this channel hostile script can only copy a branch name git reports in a listed workspace's folder, never text of its own, and can never read the clipboard. |
| The sidebar hidden completely | A narrow rail of icons | Its rows need their names, and every action in it stays a command. |

## Not in scope

A window menu drawn in a top row, and close, minimise and maximise buttons drawn by Satellite.

## Acceptance

A Satellite feature is accepted on macOS, Windows and Linux.

- [x] The sidebar's top row, the rail's and the workspace header are drag areas with their controls outside them, and drop their drag area under a dialog and the command menu. Proof, journey `frame`, which reads the sidebar's top row and the header as drag areas and the top row as none under the command menu.
- [x] The header names the repo and workspace, writes out a hostile name and follows the switcher. Proof, journey `frame`.
- [x] The menu opens, copies the branch name and closes by keyboard, with focus back on its button. Proof, journey `frame`, with the copy recorded by the driver.
- [x] The first step that applies shows, and every unknown, a working or asking session, hooks that seem off and a nested worktree hold back the steps they should. Proof, `next-step.test.ts`.
- [x] Each step opens what it names. Proof, journey `pull-request` for See what failed, Review changes and Merge on GitHub, journey `workspaces` for Archive, and a driver run on `changes-requested` for See what blocks.
- [x] Copy branch name reads the branch itself, refuses a detached head and a name with hidden, invalid or shell characters, copies at most once a second, only in front and while its page lives, never late or over a newer copy, and takes nothing but a workspace. Proof, `branch-copy.test.ts` with real git and `registry.test.ts`.
- [x] A count of uncommitted files kept after git ran out of time, or read before the list it is used with, never counts as a known zero, and an unchanged list keeps its date. Proof, `changed-files.test.ts` with real git, `next-step.test.ts` and `use-changes.test.ts`.
- [x] Nothing in the bar overlaps or leaves it with long names at 960, 1024 and 1440, with the rail open, with the sidebar hidden and with both hidden. Proof, driver runs on `pr-open`, with long names put in the page, that compare the element boxes.
- [x] As the bar narrows the branch goes first, then the lines, then the pull request shortens, and nothing comes back. Proof, driver runs from 1800 to 960 that compare the element boxes, on `title-bar` with another branch checked out for the branch and the lines and on `pr-open` for the lines and the pull request, and the header alone in a browser for all three.
- [x] Merge on GitHub shows and stays in a quiet repo, goes after an uncommitted edit, and after a commit that looks pushed stays away until the next pull request read. Proof, driver runs on `pr-open` against the log of the stand-in `gh`.
- [x] Focus moves to the menu button when the Merge on GitHub step goes behind its link dialog, and to Remove this repo when the folder goes missing with the menu open, and the bar then drags again. Proof, driver runs on `pr-open`.
- [x] New workspace, the command menu row and a Needs you row in the sidebar run their commands. Proof, journey `frame`.
- [x] Hide the sidebar gives the centre its width, comes back after a restart and Show the sidebar sits clear of the traffic lights and shows it again. Proof, journey `frame`.
- [x] The title bar options per system with a 44px overlay, and overlay colours equal to the tokens in `app.css`. Proof, `src/main/platform/title-bar.test.ts`.
- [ ] The traffic lights, the overlay on either side and a double click on a top row behave as the system's own title bar. Proof, a person on each system, since a quiet window shows no frame.
