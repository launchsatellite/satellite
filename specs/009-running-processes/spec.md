# 009 Running processes

Status **Done** · Depends on **004**

## Why

Agents start dev servers, watchers and builds, and then the user loses track of what is still running and on which port. Satellite shows the processes each workspace's agents and its terminal started and lets the user stop one.

## Scope

- A count of running processes on the workspace row and in the workspace header.
- The list is the Running panel of the rail ([015](../015-layout/spec.md)). It shows only while something runs, or while the problem of a failed Stop remains, with the count and the first port in its header. It starts folded, and the header's count opens it. When the last process ends, focus that was in the panel moves to the next panel's header. Each row shows the command, the session or terminal ([016](../016-terminal/spec.md)) that started it, how long it has run and any port it listens on.
- Only long-lived processes that descend from the workspace's sessions or its terminal are listed. What an agent starts without a shell, such as its own helpers, is left out, while what the terminal's shell starts itself counts.
- A port opens in the system browser. Only loopback addresses are ever opened.
- Stop ends one process and its children. Satellite only sets out to stop its own sessions and the processes that descend from them, and checks each one first. In rare cases the system reuses a process id at just the wrong moment, and the checks can miss it.
- The list updates on a slow timer and when a session finishes a turn.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| Descendants of the session's process | Every process whose folder is the worktree | The process tree is available on every platform without extra privileges. |
| No process output | A log view | The agent or the terminal already shows the output of what it runs. |
| A panel of the rail | A popover under the count | It stays in view beside the changes and is gone when nothing runs. |

## Not in scope

Starting processes. Agents and the terminal start them.

## Acceptance

- [x] A process started by a session appears with its command and age, and leaves when it ends. Proof, scenario `dev-server`.
- [x] The header's count opens the panel, the port's link dialog leaves it open, and after Stop the panel goes and focus moves to the next panel's header. Proof, the `processes` journey.
- [x] A listening process shows its port and the link opens the loopback address. Proof, the same scenario.
- [x] Stop ends the process and its children. Proof, the same scenario.
- [x] A process id that does not descend from a session is refused. Proof, unit tests.
- [x] The process table parses on macOS, Windows and Linux. Proof, unit tests on recorded output.
