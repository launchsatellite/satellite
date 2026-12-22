# 022 Deck

Status **Done** · Depends on **004, 005, 007, 009, 014, 015, 016, 017, 021**

## Why

Everything in Satellite belongs to a project, so a question about your week, research before an idea is a task, or an extension you want built for yourself has nowhere to go. Today that means a terminal opened in some random folder, outside Satellite and outside Inbox. The Deck is your own room in Satellite, beside every project and part of none. You talk to any agent about anything there, try ideas before they are anyone's task, and shape Satellite itself, in one folder that stays yours, so the agents there learn you over time.

## Scope

### The room

- The Deck is one folder, `~/.satellite/deck`, made the first time the Deck opens, with mode `0700` off Windows. The folder and what is in it are yours and your agents', since Satellite only makes it and reads it. It is no Git repository, so Satellite reads it with no `git`, and a link in its place is refused.
- There is one Deck. It is no project, so the project list, Remove this project, Project settings and Archive never touch it, and it has no workspaces.
- Its agents and its terminal always run on your setup, the default every project starts on ([019](../019-profiles/spec.md)), and the Deck offers no profile choice.

### The sidebar's top

- The sidebar's top row holds the traffic lights on macOS, then New workspace as a small ghost icon button with the `compose` icon and Cmd+N in its tooltip, then Hide the sidebar. The lockup's row and the filled New workspace button leave the sidebar, and the Twin mark leads it from the Deck's tile.
- Under the top row come the Deck's plate, then Search or run a command, then the projects.

### The plate

- The Deck's plate leads the sidebar, and every pinned project wears the same plate ([002](../002-shell-and-projects/spec.md)). It holds the Twin mark on a neutral tile, the word Deck, at its right the most urgent pixel of its sessions and how many sessions it holds, and under the name one live line.
- The line says Ask anything, try an idea while no session is open, the name of the session that needs you as `<session> needs you` in `sigfg` while one does, and otherwise the name of its busiest session, working before done before running before idle. A session's name is what its agent gave it, as on its tab.
- While a session there needs you, the plate takes a `signal` edge. While the Deck is shown, it takes the selected fill. Pressing it, or Enter on it, opens the Deck. Its accessible name reads Deck, the state and the line.
- The command Go to the Deck, on Cmd+0, or Ctrl+Shift+0 on Windows and Linux, opens it from anywhere.

### Inside the Deck

- The Deck opens in the centre the way a workspace does. Its header is the Twin mark at 14px, Deck in semibold and the folder in Geist Mono `dim`, then the running process count when above 0 and the `more` menu, with Show in the file manager and, as [024](../024-cloud/spec.md) says, Add a cloud copy. It has no branch, no lines, no pull request, no next step and no Project settings.
- Its sessions are tabs, as in any workspace, with every agent of [017](../017-agent-choice/spec.md) in the plus menu, resume of Claude Code and Codex conversations started there, the Terminal tab of [016](../016-terminal/spec.md) and open files.
- The rail's first tab reads Deck and holds Files ([007](../007-files/spec.md)) for the Deck's folder, read only, with no Git letters, and Running ([009](../009-running-processes/spec.md)) for what its sessions started. Ready, Changes, Commits and Worktrees are left out. Extension rail views follow as tabs, and an extension view sees the Deck as its context, as Decisions says.
- An empty Deck shows one sentence, Your room in Satellite, its line Ask anything, try an idea, shape Satellite. One folder that's yours., and the large button that starts the last used agent, with its chevron to pick any other, as in a workspace.
- New workspace while the Deck is shown works in the first project in the sidebar, as it does with nothing selected.
- Whether the Deck was shown comes back after a restart, like the selected workspace.

### Everywhere else

- A Deck session that needs you joins Inbox as a row with the Twin tile and the name Deck, no project after it, and the usual sentence, Claude Code needs you. Its notification names Deck the same way, and Go to what needs you visits it in Inbox order.
- Agents lists Deck sessions in their groups with Deck as their place, and its filter row has a Deck chip before the projects. The Board shows them as tiles like any other.
- The command menu runs every session command on the Deck while it is shown, as it does on a workspace.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| One room outside every project | Asking in a project, or a scratch project you add yourself | A personal question or an idea before its task belongs to no repository, and a project must be a Git repository whose files Satellite leaves alone. |
| A plate at the top of the sidebar with a live line | A sidebar row like a workspace's, or an icon-only button | A row reads as one more item in a list, and an icon alone says nothing about what it opens. A place you go deserves a name and a plate, the shape every pinned project shares, and its line says what happens inside. |
| The Deck first, New workspace as an icon in the top row, no lockup | The lockup on its own row over a filled New workspace button, the mark beside the traffic lights, or only a quieter button | The filled button was the loudest thing in the sidebar for an action already on Cmd+N, the command menu and every project's row, and the lockup repeated what the dock says while the top row stood empty. The Deck's tile carries the mark where the lockup was, the top row does work beside the traffic lights, and what's live moves up about 70px. |
| The name Deck | Home, Base, Bridge, Lab, Hangar, Uplink | On a ship the deck is where you talk, plan and steer. Home reads as a page and is already the home folder's name in Inbox, Base and Bridge already mean the base branch and the bridge between the processes, Lab fits experiments but not a chat about your week, Hangar reads slowly, and an icon named Uplink was hard to understand. |
| One shared folder | A folder per session or per topic | One folder lets every agent there read what the others wrote, so the room learns you. Separate pieces of work are separate sessions, as tabs. |
| Your folder inside `~/.satellite` | A folder you pick, or one in your home folder | Satellite's home is the one place it keeps a folder of its own making, so the Deck lives beside its state and leaves the rest of your home alone, while what agents write there stays yours. |
| Nothing preset in the folder | Satellite's own instructions and skills written into it | The room is yours. What an agent there needs it asks for, and nothing Satellite writes has to be kept in step with it. |
| No workspaces and no Git | Worktrees inside the Deck | A workspace exists to keep agents' changes to one repository apart. The Deck has no repository, so parallel work is more sessions in one folder. |
| No handoff feature | A Hand off button that turns a file into a new workspace's request | You take what is worth building to a project yourself, through New workspace, which already starts a task in one step. |
| Your setup's accounts | A profile of its own | A profile exists to keep a client's or a company's accounts to their projects. The Deck is yours. |
| Extensions see the Deck as their context, a place named Deck with its folder, and keep its data in their own folder for it | Extension views empty in the Deck | Notepad and the views people add should work in their own room as well, without a second contract. |

## Not in scope

Handing work from the Deck to a project. Tools that let an agent drive Satellite, such as installing or reloading an extension. Git, workspaces, worktrees or a profile choice in the Deck. More than one Deck.

## Acceptance

A Satellite feature is accepted on macOS, Windows and Linux.

- [x] The sidebar's top row holds New workspace as an icon button beside Hide the sidebar, with no lockup and no filled button, and the plate sits first under it, above Search or run a command. Proof, screenshots in light and dark on macOS and a verify scenario on Linux.
- [x] The plate shows above Search with the Twin tile, Deck and the line Ask anything, try an idea on a fresh home, and `~/.satellite/deck` is made, with mode `0700` off Windows, only once the Deck opens. Proof, a verify scenario on a fresh home and the `deck` journey.
- [x] Pressing the plate, Enter on it and Cmd+0 or Ctrl+Shift+0 open the Deck in the centre with its header, the empty sentence and the large start button, and the plate takes the selected fill. Proof, the `deck` journey.
- [x] A stand-in Claude Code session starts in `~/.satellite/deck`, its tab shows in the Deck, the plate's line shows its name and its pixel shows working, and the count reads 1. Proof, the `deck` journey with the stand-in agent.
- [x] A Deck session that needs you gives the plate a `signal` edge and the line `<session> needs you`, adds an Inbox item named Deck with no project, a notification naming Deck, and Go to what needs you opens it. Proof, a verify scenario with the stand-in's needs-you hook.
- [x] Agents lists the Deck session under Deck with a Deck chip first in the filter, and the Board shows its tile. Proof, a verify scenario.
- [x] The Terminal tab opens a shell in the Deck's folder, and Codex and a custom agent start there. Proof, a verify scenario with stand-ins.
- [x] The rail shows Deck as its first tab, Files lists the Deck's folder with no Git letters, and Ready, Changes, Commits and Worktrees are absent. A file written by the session shows in Files by itself. Proof, a verify scenario.
- [x] Satellite runs no `git` or `gh` in the Deck's folder. Changes, pull request and workspace requests for the Deck answer not found without starting a tool, and Files lists and finds names in it without `git`. Proof, handler tests and folder listing and name index tests.
- [x] An extension rail view shown in the Deck gets the Deck as its context, and its store keeps its files apart from every project's. Proof, the extension fixture in a verify scenario and a store test.
- [x] A Deck session and an extension helper shown in the Deck start on your setup even when the profile files can't be read. Proof, tests with a profile store that refuses.
- [x] A link put in the Deck's place after it was made is refused by sessions and Files, and removing a project that holds `~/.satellite` stops nothing in the Deck. Proof, tests.
- [x] The Deck shown before quitting is shown again after a restart, and its Claude Code conversation is offered to resume. Proof, a verify scenario across a restart.
- [x] New workspace while the Deck is shown opens in the first project in the sidebar. Proof, a verify scenario.
- [x] The plate, the Deck's header and its empty sentence match DESIGN.md in light and dark. Proof, screenshots of both.

## Next

Proposed, not approved. The Deck could be the one place whose agents get Satellite's own tools, through a Model Context Protocol server Satellite starts for those sessions alone, so an agent there installs, reloads and turns on an extension it built, while anything that runs code still asks you and no project's session ever gets them.
