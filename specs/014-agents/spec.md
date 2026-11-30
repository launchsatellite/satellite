# 014 Agents

Status **Done** · Depends on **004, 005**

## Why

With agents running in several repos at once, the sidebar shows each workspace's most urgent pixel and Needs you shows only what needs you. Nothing answered the simple question of what every agent is doing right now. Agents lists every session in every repo in one place, and one key opens the one you pick.

## Scope

- An Agents row at the foot of the sidebar, with the `agents` icon and its shortcut, and the command Show every agent on Cmd+G, or Ctrl+Shift+G on Windows and Linux, which opens Agents as a page in the centre and closes it again.
- It lists every open session tab across all repos, grouped Needs you, Nothing blocks, Working, Running, Done, and Idle or stopped, so a stopped tab still has its row. A session waiting on its pull request, failed checks, changes asked for or conflicts, sits under Needs you, and one whose pull request is open with nothing blocking its merge under Nothing blocks, unless it works or is a custom agent that runs. Running holds custom agents ([017](../017-agent-choice/spec.md)), whose status can't be seen. A finished turn stays under Done until its workspace is seen, as its sidebar row does ([002](../002-shell-and-projects/spec.md)), and then reads Idle.
- A row is the status pixel, the workspace's name with its repo and the session's name under it, with the parent folder when two repo names read the same, the state in words, with why a session stopped when it knows, such as Hit a usage limit or Stopped unexpectedly, the pull request's number or no PR, and how long it has been in that state. A row says only what Claude Code's hooks, Codex's status reports ([017](../017-agent-choice/spec.md)) and gh say, and for a custom agent only whether it runs, and Satellite never reads a session's screen.
- Needs you goes longest waiting first, every other group in sidebar order, and the list follows the sessions live.
- Enter or a click on a row opens its workspace on that session and puts focus in its terminal, as a Needs you row does. Escape goes back.
- With no session open anywhere it says No agent session is open in any repo.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| A page in the centre, grouped by what you do next | A palette mode, like Commands and the switcher | With several agents running it is the home screen, and a page has room for the state, the pull request and the time that a palette row has not. |
| Every session, stopped ones included | Only sessions that are running | A stopped tab is still open in its workspace, and the list should match the tabs. |
| Done means not yet seen | Done for every finished turn until the next prompt | The page answers what to look at, and a turn the user already saw asks nothing more than an idle session does. |

## Not in scope

Starting, stopping or answering a session from the list. Those stay in the session's own terminal.

## Acceptance

A Satellite feature is accepted on macOS, Windows and Linux.

- [x] The Agents row and Show every agent open the page, with each open session in every workspace grouped by its state. Proof, scenario `fresh-repo` in light and dark after a workspace started its session, the agent in the real window with scenario `needs-permission`, sessions in alpha and beta read as Working and Idle in light and dark, and the `inbox` journey, which finds alpha as Needs you in Agents.
- [x] A turn that finished in a workspace not on screen reads Done until that workspace is opened, then Idle. Proof, the `inbox` journey.
- [x] Choosing a row opens its workspace on that session with focus in its terminal. Proof, the `inbox` journey, where Enter on alpha under Needs you in Agents selects alpha with the keys in its terminal.
