# 017 Agent choice

Status **Done** · Depends on **004, 012, 016**

## Why

People work with more than one coding agent, and some build their own. Each session runs the agent the user picks, in that agent's own interface, with the best support that agent allows.

## Scope

- **Agents.** Claude Code, Codex and Grok Build are built in. A built-in agent is one entry that says how it is found, started, resumed and read, and whatever it can't do is not offered. Claude Code works as its own spec says ([004](../004-claude-code-sessions/spec.md)).
- **Start.** Start and the plus use the last used agent and name it. The arrow beside each lists every agent in a fixed order with a check on the one they start, and the plus's arrow ends with a line and Terminal. Choosing an agent starts it there. It becomes the last used one only after it started, and Terminal never does. When the last used agent can't be found, Satellite says so and never starts another in its place. New workspace offers the same choice, and its request goes to the chosen agent as its first message.
- **Codex.** Satellite runs the user's own `codex`, at least 0.172.0, and never its npm batch file on Windows. `--no-daemon` keeps its work inside the session, so Running processes, closing and crash recovery see all of it. Its approvals, sandbox, sign-in and settings stay the user's, apart from the terminal title, which for that session holds only the session's name.
- **Codex status.** It comes only from the status reports Codex prints (OSC 7501), read in the background process within bounds. Working, needs you, done and idle follow them, and an error rests at idle. Before the first report, and after one that clears it, its status can't be seen, so closing and quitting ask. Only a report's state counts, from one without a record id, and its other fields are ignored. A report only sets a status. It starts, answers and approves nothing.
- **Codex resume.** It is offered only on a click and opens Codex's own list for the folder, since no way to choose a session's id was found. It is refused while a Codex session in that workspace is open, or is lost and not confirmed gone, and while any lost session saved for that folder may still run, Claude Code's included, since a saved hold names no agent. The id that holds a lost Codex session is Satellite's own and never reaches Codex. Nothing of Codex resumes by itself.
- **Grok Build.** Satellite runs the user's own `grok`, at least 2.0.13, the build xAI ships as Grok Build, and on Windows its `grok.exe`. `--no-leader` keeps its work in a background process of the session's own, also where Grok's servers turn its shared one on, so Running processes, closing and crash recovery see all of it. Its sign-in, settings, approvals, sandbox, Remote Control and updates stay the user's. A request is its first message, one argument after `--`.
- **Grok Build status.** It comes from the same status reports as Codex's, read the same way. Grok Build prints them only to a terminal that answers the protocol's support question, so Satellite answers it once in each Grok Build session, with the reply the protocol defines and nothing from the session, as it does for a custom agent and for no other session. On Windows the system's terminal layer answers Grok Build's device attributes question before any reply can arrive, so Grok Build turns its reports off there, Satellite doesn't answer, and its status can't be seen. Before the first report, and after one that clears it, its status can't be seen, so closing and quitting ask.
- **Grok Build sessions.** Its own start screen lists the folder's recent sessions, so Satellite offers no resume of its own and resumes nothing by itself. Its tab keeps the name Grok Build, since its title changes with what it does many times a second.
- **Custom agents.** The user adds up to 20 in Settings, each with a name, a start command and, optionally, one that starts with a message and one that resumes. A missing command is not offered. They follow the built-in agents in every choice and run their own interface in a session. Satellite reads no title from them, types no request into them, and pasting and dropping follow Terminal's rules ([016](../016-terminal/spec.md)). Their tab keeps the name the agent had when it opened.
- **Custom agent status.** A custom agent that prints the same status reports as Codex gets the same states, read by the same reader under the same rules, with no setup. Once it has reported, its session counts wherever a Codex session's state counts, its tab, row and tile, Agents and the Board, Inbox, the answer card and notifications for needs you, the main bar's next step and the questions before closing and quitting. Inbox names it by the name the user gave it, and a notification says only that a custom agent waits. One that never reports, or whose last report cleared it, shows only running or stopped, so closing and quitting ask and the main bar offers no next step while it runs. Satellite adds no flag, setting, hook, environment variable or typed text for this. It reads what the agent prints and answers the protocol's support question once in each session, as it does for Grok Build and for the same reason apart from on Windows, with the reply the protocol defines. A report still only sets a status, and its title, message and app name are never read, shown or kept. Anything that prints in the session, a program the agent starts or a file it shows included, can print a report, so it can raise a needs you that is false, at most one Inbox item and a notification every five seconds with no words of its own, or read as resting while it works so closing and quitting don't ask, either lasting until the next report or the session's end in an agent that reports nothing itself, and a printed support question makes Satellite type that one fixed reply into the agent once.
- **Custom commands.** A command is typed on one line and kept as a program and its arguments, never a shell line. Single or double quotes group words, and nothing else is special, backslashes included. `{message}` stands once, as an argument of its own, only in the command that starts with a message. That command can't name a common shell, awk or a program that starts others, put `{message}` right after a known flag that takes code, or name a common interpreter without its script's full local path right after it, so modules and subcommands are refused too. Every word counts, and so does what a full path links to. Satellite checks this when it saves and at every start with a request. No list knows every such program, so the question also says that a program that runs text as code would run the request. The program is a name found on the user's `PATH` or a full path, never relative, and on Windows only an `.exe` or `.com` with a drive letter, never a network or device path, though a drive letter may stand for a network drive. Satellite saves its full path, checks it again at every start and never looks for another in its place. A full path may sit inside a repository, where whoever changes the repository changes what runs, so the question shows every path in full. It checks the command, not what a script or file it names holds.
- **Confirming a custom agent.** Every save, a new name included, first shows the name, each program's full path and every argument in a system question that starts on Cancel, where anything but plain ASCII, and padding with spaces, is written as codes. A command takes at most 100 arguments. A command too long to show in full is refused. After that the page can only name a saved agent by its id. They live in Satellite's own folder, and repositories add none. Confirming doesn't make an agent safe, since it runs with the user's rights.
- **Custom requests.** A request for a custom agent starts with a letter or a number, so its program can't read it as an option. A request it can't take stays on the New workspace page with the reason, before any workspace is made.
- **Custom resume.** It is offered only on a click, under the same rules as Codex's, for that one agent.
- **Removing a custom agent.** Open sessions keep running. If it was the last used agent, Claude Code takes its place and the buttons name it, as they do when the saved agents can't be read, which Satellite says.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| Each agent's own interface | A chat interface of Satellite's | The agent's makers keep it current, and Satellite stays light. |
| One entry per built-in agent, each with its own support | One common feature set | A common set would hold each agent to what all of them can do. |
| `--no-daemon` for Codex | Codex's shared background server | Work in a shared server would outlive the session and hide from Running processes, closing and crash recovery. |
| Status reports for Codex | Codex hooks, reading its screen | Its hooks need the user's trust, which Satellite never gives for them. A screen changes with every release. |
| `--no-leader` for Grok Build | Grok's shared background service | Work in a shared service would outlive the session and hide from Running processes, closing and crash recovery. |
| A custom agent's status from the reports it prints by itself, with the support question answered once | Running or stopped only, a flag, setting, hook or environment variable added to its command, a status command the user fills in | Many agents print the reports unasked, so reading them costs the user nothing and changes nothing the agent runs with. Anything added to a command the user confirmed would run something they never saw. |
| Answering Grok Build's support question once, apart from on Windows | Grok Build's hooks, its terminal title, a setting written into its config | Its hooks run only in a folder the user trusted, from files that are the user's. Its title changes with every release and setting. Its config is the user's. |
| Grok Build's own start screen for earlier sessions | `--resume` with no id | That resumes the folder's newest session, which can be another tab's. |
| Codex's own list to resume | `resume --last` | The last session can be another tab's. |
| Codex named like Claude Code | Codex (preview) with a note that it has not been tested with a real account | Built-in agents are equals, and Codex's support is proven with a stand-in built from its source. |
| Last used agent | A default in Settings | One choice fewer, and it follows what the user does. |
| A system question for every save | A dialog in the page | The page could press its own button. |
| The confirmed program's full path | Looking its name up at every start | What runs is what the user saw. An update that moves the program means saving the agent again. |
| Agents named in words | Their makers' logos | The makers' rules ask for permission to use them. |
| Commands as a program and arguments | A shell line | No quoting, expansion or second command can slip in. |

## Not in scope

- A chat interface, plugins, a packer or a marketplace. Profiles are [019](../019-profiles/spec.md).
- Stop, status, setup or cleanup commands, and permission prompts turned off.
- Exact resume by id and resuming by itself for Codex, Grok Build and custom agents.
- A profile's own Grok Build folder. A Grok Build session uses the user's own setup in every project.
- Work an agent runs on another machine.

## Acceptance

Codex is proven with a stand-in built from its source, Grok Build with one built from its docs and the help its published program carries, and a reporting custom agent with a stand-in built from the protocol's text at revision 0.4, never with a real account or a real agent of someone else's.

- [x] Codex starts in the workspace's folder with `--no-daemon`, its title setting and the request as one argument after `--`, so a request such as `resume` is never a command. Proof, unit tests and journey `codex`.
- [x] Its reports move its pixel, Inbox and Agents, split ones included, and broken, oversized or unknown ones do nothing. Proof, unit tests, journey `codex`, and scenario `codex` for Agents.
- [x] A report printed in a real terminal arrives on macOS, Windows and Linux. Proof, a unit test with the real pseudo terminal.
- [x] Resume opens Codex's own list only on a click, and is refused while a Codex session there is open or lost. Proof, journey `codex` and unit tests.
- [x] Start, the plus and New workspace name and use the last used agent, also after a restart. A failed start doesn't change it and never starts another agent. Proof, journeys `codex` and `missing` and unit tests of the saved state.
- [x] Claude Code starts, resumes and reports its status as spec 004 says, and a missing Codex never stops it from resuming by itself. Proof, its unit tests and journeys, and journey `codex`.
- [x] A custom agent is saved only after the system question, runs without a shell and offers only the commands it has. Proof, unit tests of the parser, the store, the bridge and the sessions, and journey `custom-agent`.
- [x] A custom agent that reports moves its tab, its row, Inbox and its notification through working, needs you and done, and reads as running again after a report that clears it, while one that never reports stays running. Proof, unit tests and journey `custom-agent`.
- [x] A report that names another record, holds an unknown state or a control character, is too long or never ends changes nothing in a custom agent's session, and no word of a report reaches the window or a notification. Proof, unit tests and journey `custom-agent`.
- [x] Satellite answers a custom agent's support question once on macOS and Linux and never on Windows, and writes nothing else into it. Proof, unit tests and journey `custom-agent`.
- [x] On Windows a batch file is refused, and a program in a folder with spaces starts with no arguments. Proof, unit tests, one of them a real start on Windows.
- [x] A request a custom agent can't take makes no workspace and stays with the reason. Proof, journey `custom-agent` and unit tests.
- [x] The choices look right in light and dark. Proof, screenshots.
- [x] Grok Build starts in the workspace's folder with `--no-leader` and the request as one argument after `--`, and offers no resume. Proof, unit tests and journey `grok`.
- [x] On macOS and Linux Satellite answers the support question once, in Grok Build and custom agent sessions only, in time for Grok Build to report, and those reports move its pixel, Inbox and the closing question while child records do nothing. Proof, unit tests and journey `grok`.
- [x] On Windows Satellite doesn't answer, and a Grok Build session reads as unseen, so closing and quitting ask. Proof, a unit test and journey `grok` on Windows.
- [x] Its tab keeps the name Grok Build while its title changes. Proof, journey `grok`.
- [x] A missing Grok Build, or one older than 2.0.13, shows how to install or update it and never starts. Proof, journey `grok` and unit tests.
- [x] A layout saved by a newer Satellite stays untouched, and this one starts with a fresh layout it doesn't save. A Satellite from before this change sets such a layout aside and starts fresh. Proof, unit tests.
