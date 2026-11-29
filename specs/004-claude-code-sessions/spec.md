# 004 Claude Code sessions

Status **In progress** · Depends on **003**

## Why

The agent pane is the reason Satellite exists. It runs the user's real Claude Code in each workspace, keeps every session alive while the user looks elsewhere, and knows whether each one is working, needs the user or is done.

## Scope

- The centre runs the user's installed `claude` in the selected workspace's folder, in a terminal Satellite owns. Sign-in, settings, hooks, skills and MCP servers are the user's own, untouched.
- Several sessions per workspace as tabs, with a button and a command to start one and to close one.
- Sessions keep running when another workspace is selected, and switching back shows them exactly as they were.
- Each session is launched with a session id Satellite chooses and with status hooks for that process only, in a short-lived settings file in the Satellite home passed with `--settings`. The hooks post to a listener on the loopback address with a secret made for that launch. Nothing is written to the user's Claude Code settings or the repo.
- A session started from the New workspace page gets the typed request as its first message, passed as Claude Code's documented positional prompt after `--` and every flag, so Claude Code starts interactive and sends it. The request holds two words or more, at most 8000 characters and no NUL, because Claude Code runs one of its own commands when the only argument is exactly that command's name. Nothing but the typed words goes in, and a restart or a resume never sends it again.
- Status per session, idle until its first request, then working, needs you or done, and stopped once Claude Code ends. A workspace shows the most urgent status of its sessions as one pixel in the sidebar.
- Why a session stopped, in words. A turn that ends through `StopFailure` rests at idle with its reason, Claude Code hit a usage limit, couldn't sign in, stopped on an account or billing problem, stopped on a server error, or stopped on an error, read only from the hook's documented `error` type and never from its text. A Claude Code that exits with a non-zero code or a signal Satellite did not send reads as stopped unexpectedly, while closing the tab, `/exit` and quitting Satellite stay plain stopped. The tab's tooltip and accessible name, the line under the terminal and the state on the Agents page say it, with no new pixel colour.
- After a restart Satellite picks up where it was. Opening a workspace, by the sidebar, a Needs you row or a notification, resumes the conversation it was last prompted in by itself, following the id Claude Code's hooks carry. The workspace selected at launch counts as opened, so it resumes at once, and every other workspace waits until it is opened. Each start runs the session start hooks of a repository the user trusted.
- A workspace resumes by itself at most once per load of the window, when it has a recorded conversation no terminal of Satellite's holds and has had no session tab in this load. Never while the first-run guide or the tool check is open, never once Claude Code was found missing or too old, and never in a workspace whose folder is missing. At the terminal limit it shows the limit sentence and keeps its try for the next time it is opened with room. It leaves keyboard focus where it was and raises no needs you and no notification.
- The guard sees only Satellite's own terminals. A `claude` the user runs elsewhere on the same conversation is invisible to it, as it is to Resume session.
- Closing a workspace's last tab, resumed or fresh, or a resume that fails leaves the offer to resume or start a new session, and nothing starts again by itself. Older conversations stay reachable through Claude Code's own `/resume` picker.
- Quitting or closing the window asks first while a session is working or needs you, while a session's hooks are off so its status can't be seen, or while Running processes lists a process Claude Code started, and whenever that list can't be read within 2 seconds. The question names what stops, with counts. Otherwise idle and done sessions end quietly, and each workspace comes back to the conversation it was last prompted in.
- Send to Claude Code. A command that types a prepared request into the selected session's prompt as one line of plain text and never submits it. Line breaks become spaces, control and hidden characters are stripped, and the request holds at most 800 characters, the most Claude Code shows before folding a paste into a placeholder. It works once Claude Code has reported the user's first request in that session, and never while the session needs the user.
- Terminal behaviour matches what Claude Code expects. Shift+Enter, image paste, dropped files as paths, links that always ask before they open in the system browser, colours that follow the theme, and scrollback with a limit.
- Files dragged over a session light up that session's whole pane, its terminal and the line under it, with Drop to add to Claude Code's prompt, and only that pane. In the repo view that is the pane below the header of the tile under the pointer, focused or not, and the drop focuses that tile. A drop types the paths and never submits, and a session that has ended lights up nothing and takes no drop.
- The moments around Claude Code are drawn by Satellite. Not installed, session ended, stopped unexpectedly.
- In the repo view every open session shows as a tile, the same terminal moved by CSS alone so it never restarts, and only the terminals on screen draw with WebGL. The focused tile takes typing and Send to Claude Code, and Escape, plain Ctrl keys and Alt reach Claude Code there as in the single view.
- Sessions sit in the centre of the window, in one tab strip that also holds the files opened from the rail, and a file in front hides the terminal without ending its session.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| Hooks over loopback HTTP with a secret per launch, in a settings file in the Satellite home | A helper script per hook, the hooks inline on the argument list | No shell differences between platforms, nothing installed, and the secret stays out of process listings and the environment. |
| An idle status before the first request, drawn grey | Starting at working or done | A session nobody has prompted is honestly idle. |
| Every link from the terminal asks first, naming the site and the full address | Opening a link whose text matches its address at once | Output can hide part of an address, and what is seen must be what opens. |
| Send waits for the first reported request and strips line breaks | Sending at once, multi-line text | Nothing earlier proves the trust question was answered, and a line break could submit. |
| Typing into the prompt without submitting | Submitting for the user | The user always reads what is sent in their name. |
| Resuming by itself the first time a workspace is shown | Resuming every workspace at launch, or only on a click | A resume costs no model request until the first message, so picking up where it was is cheap, while starting every workspace at once would run each repository's session hooks and fill the terminal limit for conversations nobody opened. |
| A once per load rule kept in the interface, on top of the background process's start checks | A separate automatic start request | An automatic start is the same request as the button, which the background process already bounds to a recorded conversation none of its terminals holds, so a second request would only widen the bridge. |
| Asking at quit only while work would be lost, a session mid-task, a session whose status can't be seen or a process Claude Code started | Asking for every running session | With idle sessions resuming by themselves, a question on every quit would be noise, while unfinished work and background processes still deserve one. |
| Counting processes from what Running processes already lists, within 2 seconds, and asking when that runs out | A second way to find a session's processes, or waiting on a slow process table | One source of truth, and a quit never hangs while a doubt still asks. |
| A failed turn rests at idle with its reason | Done, or stopped | Done says the work finished and stopped says Claude Code ended, while after a failed turn Claude Code still runs, may carry on by itself after a usage limit resets, and waits for the next prompt like an interrupted turn. |
| A usage limit and an unexpected stop stay out of Needs you | Listing them in Needs you | Needs you means only the user can unblock a turn that is waiting. A failed turn is over and Claude Code waits out a usage limit by itself, the stale reset that needs Enter already asks, and a stopped session waits only on Start Claude Code, as any stopped session does. |
| Five reasons from the documented `error` type, any other value a plain error | Showing `error_details` or `last_assistant_message` | Those fields hold API text Satellite does not control, and a fixed sentence per type is honest without them. |
| A nullable `failure` beside the status in `sessions.status` | A version number on the event, a sixth status | Both processes ship in one build, so the bridge has no older reader to tell apart, and the strict schema still refuses anything else. The status set stays as it is. |
| The request as Claude Code's positional prompt after `--` | Typing it into the terminal with Enter once Claude Code draws its prompt | The argument is Claude Code's documented way to start with a first message, needs no signal that its prompt is ready, which no hook gives before the first request, and cannot land in the trust question. No shell parses it on any system, and two words keep it from naming a subcommand. |
| The drop highlight on the one pane under the pointer, its text still readable through the tint | Lighting every place that takes a drop, a full cover | One lit area says exactly where the files land, and the conversation stays in view while choosing. |

## Not in scope

The inbox and notifications belong to spec 005.

## Acceptance

- [x] The real `claude` runs in a workspace, answers a prompt and shows working then done in the sidebar. Proof, a run in the real app on macOS.
- [x] A permission request turns the pixel to needs you and approving it turns it back. Proof, scenario `needs-permission`.
- [x] Hook events map to the right status in every order they can arrive. Proof, unit tests on the status machine.
- [x] A hook request without the secret is refused. Proof, a unit test.
- [x] Two sessions in two workspaces run at once and each keeps its own screen. Proof, a journey.
- [x] A workspace that does not resume by itself offers to, and the resumed session shows its history. Proof, a run in the real app and journey `sessions`.
- [x] After a relaunch the selected workspace resumes with no click, the stand-in gets `--resume` with the recorded id, and the pixel stays idle with no notification. Proof, journey `sessions`.
- [x] A second workspace starts nothing until it is selected, then resumes once, with focus left on its row, after a switch away and back while its first answer was still on its way. Two resumes of one conversation asked at once start one process. Proof, journey `sessions` for the single resume once selected and the two asked at once.
- [x] Closing the resumed tab brings nothing back, closing a fresh session's last tab offers to resume and starts nothing, and a resume that fails shows its sentence and never retries. Proof, journey `sessions`.
- [x] Quitting with only idle sessions asks nothing, with a working session asks and counts it, and with a done session whose dev server runs asks and counts the process. Proof, journey `quit` on macOS and Linux, since it quits through `SIGTERM`, and unit tests on the rule.
- [ ] The same quit rule reaches the question through the window's close button on Windows. Proof, a run on Windows.
- [x] Send to Claude Code places the text in the prompt and does not submit it. Proof, the driver.
- [x] A session started from the New workspace page gets the typed request as its first message, as Claude Code's positional prompt after `--`, and a request Claude Code could read as one of its commands is refused. Proof, the `workspaces` journey, `claude-launch.test.ts`, `registry.test.ts` and, for the Windows command line, `pty.test.ts`.
- [x] A turn that fails on a usage limit reads as idle with Claude Code hit a usage limit, and an exit with code 1 as stopped unexpectedly, in the tab's tooltip and name, under the terminal and on the Agents page, never showing the hook's own error text. Proof, scenario `stop-reasons` in light and dark and unit tests in `session-status.test.ts`, `hook-listener.test.ts` and `terminal-sessions.test.ts`.
- [x] With `claude` missing the pane says so and names the fix. Proof, scenario `claude-missing`.
- [x] In the repo view typing reaches only the focused tile, Escape stops a turn there, Ctrl+U and Alt+Left reach Claude Code, and leaving the view keeps every session running. Proof, the `repo-view` journey on macOS.
- [x] Six sessions in the repo view keep typing as quick as one, and only the tile on screen draws with WebGL. Proof, scenario `flood` with a timing check on macOS.
- [x] A file dragged over a tile's pane lights up that pane alone, over the sidebar only the sidebar and over the rail nothing, and the drop types its path into that tile's prompt and focuses it. Proof, scenario `repo-view` by eye for what lights up and for a drop on an unfocused tile taking the focus, and the `repo-view` journey, where the dropped path reaches only that tile.
- [x] A file dragged over a session that has ended lights up nothing. Proof, a run through the driver.
- [x] The user's Claude Code settings files are byte for byte unchanged after a session. Proof, a journey that compares them.

## Next

Terminals in one process of their own, so a crash in the terminal library leaves Satellite open. Approval waits for an answer to the open question and for a throwaway spike on macOS, Windows and Linux, because Electron does not document what happens to Claude Code when that process crashes. The spike causes a real native fault, a freeze and a forced end, records what keeps running, and sets the exact result the tests below expect on each system.

- When the terminal process crashes, files, changes and pull requests keep working. Every session Satellite was not already ending reads as stopped unexpectedly.
- A crash is not proof that Claude Code ended. While Satellite stays open and until it confirms the end, the conversation can't be resumed, the session still counts for the terminal limit, archive and removal, and the hook listener stays up. Quitting asks, and counts it as a session whose status can't be seen. Confirmed means the terminal process reported that exit, or a complete, readable check after the crash shows the recorded process is gone. A dropped row or an unreadable start confirms nothing. Once confirmed, the session's secret and settings file are removed. A process id that never arrived is unknown, never proof that nothing started.
- A crash by itself never forgets a resume record, not even before a resumed session's first hook.
- Satellite records each session's process id and start time, as precisely as the system reports it, once it can tie them to the process it started. After a crash it ends only a process that still matches and what it can prove descends from it, with the start checks and small remaining window Stop has in Running processes. It then never signals by id or group alone, or when the process table can't be read. In a normal close the background process signals only a process whose recorded start matches. When it can't check, only the live terminal process may force-close that terminal, once it has checked that the terminal has not exited. A program that detached, lost its parent or started too late to record may keep running, and Running processes can't list it.
- No stopped session starts again by itself. A workspace not yet opened in this load may still resume once when opened, which can start a new terminal process.
- Starts and closes have time limits. While Satellite stays open, a missing reply leaves the outcome unknown and never allows a second process on the same conversation. A late start reply never opens a session and is used only to check and end that process, and a late exit only confirms the end of its own terminal. A frozen terminal process can't hold up a quit past its limit, which includes the whole end chain and the terminal process's own end. Noticing a freeze while idle is out of scope.
- Only this process loads the terminal library, and it only runs the terminals it is told to. The background process keeps every decision, and the page's bridge stays as it is.
- Messages are checked in both directions and bounded in size, and so are queued input and open requests. Each terminal has a fixed output allowance in the terminal process, which pauses there until the background process acknowledges it, and what still arrives while paused has its own limit and is kept without loss.
- Claude Code gets the environment it gets now, sent only in its start message and never logged. The terminal process does not disclaim macOS permissions or allow unsigned libraries, and macOS prompts still name Satellite.

| Proposed | Rejected | Why |
| --- | --- | --- |
| One process for all terminals | One process per session | A crash ends every session, while one each adds up to 15 processes and more to start, watch and end. |
| A new process at the next allowed start | Restarting and resuming everything at once | A crash that repeats would loop, and every resume runs the repository's session hooks. |
| Resume only once Claude Code is confirmed gone | Resume as soon as the terminal process crashes | Two Claude Code processes on one conversation can corrupt it. |

Proposed acceptance

- [ ] With a prompted session in each of two workspaces, ending the terminal process leaves the window open. Both read as stopped unexpectedly, nothing stopped starts by itself, and each conversation resumes on request once its Claude Code is confirmed gone. Proof, the `quit` smoke journey if it stays small and reliable, otherwise a run on all three systems before merging, with the process identified before it is ended.
- [ ] After that crash a child in the same process group and one in its own end as the spike set for each system. Proof, the same journey, which tells a surviving child to exit through a private channel, while the child also exits by itself after a fixed time.
- [ ] A reused id with another start, a start that doesn't match, a dropped row, an unreadable table and an id that never arrived signal nothing. An unconfirmed session can't be resumed and still counts, and its record survives. Proof, unit tests.
- [ ] A missing or late reply, or a frozen terminal process, never allows a second start, and quit keeps its limit. Proof, unit tests with a fake process and a run that quits with the real one frozen and leaves no terminal process and no more of Claude Code than the spike allows.
- [ ] Output stays within its allowance while the background process stops acknowledging, then continues with nothing lost. Wrong and oversized messages, and messages for another terminal or an earlier terminal process, are refused, apart from late start and exit replies, which serve only cleanup and confirmation. Proof, unit tests.
- [ ] Claude Code's environment matches today's. Proof, the stand-in. A macOS permission prompt names Satellite. Proof, a person's run of the packaged app.
- [ ] Only the terminal process reaches the terminal library, and every fuse stays the same. Proof, a check of the built import graph, then the packaged journeys and the packaging job.
- [ ] Typing delay, output speed and total app memory are reported before and after with the same steps. Proof, scenario `flood` on macOS and a memory reading with one session.

## Open questions

- Before approval, when Satellite can't confirm that Claude Code ended, what does it say, how do people get the conversation and its terminal slot back, and what protects that conversation after Satellite restarts, when today's guard no longer knows about it? Quitting alone is not a safe way out.
