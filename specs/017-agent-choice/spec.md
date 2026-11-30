# 017 Agent choice

Status **In progress** · Depends on **004, 012, 016**

## Why

People work with more than one coding agent, and some build their own. Satellite started only Claude Code. Here each session runs the agent the user picks, in that agent's own interface, with the best support that agent allows.

## Scope

- **Agents.** Claude Code and Codex are built in. A built-in agent is one entry that says how it is found, started, resumed and read, and whatever it can't do is not offered. Claude Code works as before ([004](../004-claude-code-sessions/spec.md)).
- **Start.** Start and the plus use the last used agent and name it. The arrow beside each lists every agent in a fixed order with a check on the one they start, and the plus's arrow ends with a line and Terminal. Choosing an agent starts it there. It becomes the last used one only after it started, and Terminal never does. When the last used agent can't be found, Satellite says so and never starts another in its place. New workspace offers the same choice, and its request goes to the chosen agent as its first message.
- **Codex preview.** Choices call it Codex (preview), and Satellite says it has not been tested with a real account. Satellite runs the user's own `codex`, at least 0.172.0, and never its npm batch file on Windows. `--no-daemon` keeps its work inside the session, so Running processes, closing and crash recovery see all of it. Its approvals, sandbox, sign-in and settings stay the user's, apart from the terminal title, which for that session holds only the session's name.
- **Codex status.** It comes only from the status reports Codex prints (OSC 7501), read in the background process within bounds. Working, needs you, done and idle follow them, and an error rests at idle. Before the first report, and after one that clears it, its status can't be seen, so closing and quitting ask. Only a report's state counts, from one without a record id, and its other fields are ignored. A report only sets a status. It starts, answers and approves nothing.
- **Codex resume.** It is offered only on a click and opens Codex's own list for the folder, since no way to choose a session's id was found. It is refused while a Codex session in that workspace is open, or is lost and not confirmed gone, and while any lost session saved for that folder may still run, Claude Code's included, since a saved hold names no agent. The id that holds a lost Codex session is Satellite's own and never reaches Codex. Nothing of Codex resumes by itself.
- **Send.** Send to Claude Code stays with Claude Code. With a Codex session selected it says so.
- **Custom agents.** The user adds one in Settings with a name, a start command and, optionally, one that starts with a message and one that resumes. A missing command is not offered. With no message command the request stays on the New workspace page with the reason. Each command is a program and its arguments, never a shell line, and `{message}` stands alone as one argument. It runs the agent's own interface in a session that shows running or stopped. Before a command is saved or changed the background process shows it in full in a system question that starts on Cancel. After that the page can only name a saved agent by its id. Repositories add none.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| Each agent's own interface | A chat interface of Satellite's | The agent's makers keep it current, and Satellite stays light. |
| One entry per built-in agent, each with its own support | One common feature set | A common set would hold each agent to what all of them can do. |
| `--no-daemon` for Codex | Codex's shared background server | Work in a shared server would outlive the session and hide from Running processes, closing and crash recovery. |
| Status reports for Codex | Codex hooks, reading its screen | Its hooks need the user's trust, which Satellite never gives for them. A screen changes with every release. |
| Codex's own list to resume | `resume --last` | The last session can be another tab's. |
| Last used agent | A default in Settings | One choice fewer, and it follows what the user does. |
| A system question for each saved command | A dialog in the page | The page could press its own button. |
| Commands as a program and arguments | A shell line | No quoting, expansion or second command can slip in. |

## Not in scope

- A chat interface, profiles, plugins, a packer or a marketplace.
- Stop, status, setup or cleanup commands, and permission prompts turned off.
- Exact resume by id and resuming by itself for Codex and custom agents.
- Work an agent runs on another machine.

## Next

- The agents' icons beside their names, once the maintainer has decided about their makers' logo rules.

## Acceptance

Codex is proven with a stand-in built from its source, never with a real account.

- [x] Codex starts in the workspace's folder with `--no-daemon`, its title setting and the request as one argument after `--`, so a request such as `resume` is never a command. Proof, unit tests and journey `codex`.
- [x] Its reports move its pixel, Needs you and Agents, split ones included, and broken, oversized or unknown ones do nothing. Proof, unit tests, journey `codex`, and scenario `codex` for Agents.
- [ ] A report printed in a real terminal arrives on macOS, Windows and Linux. Proof, a unit test with the real pseudo terminal.
- [x] Resume opens Codex's own list only on a click, and is refused while a Codex session there is open or lost. Proof, journey `codex` and unit tests.
- [x] Start, the plus and New workspace use the last used agent, also after a restart. A failed start doesn't change it and never starts another agent. Proof, journeys `codex` and `missing` and unit tests of the saved state.
- [x] Claude Code starts, resumes, reports its status and takes sent requests as before, and a missing Codex never stops it from resuming by itself. Proof, its unit tests and journeys, and scenario `inbox` with no Codex.
- [ ] A custom agent is saved only after the system question, runs without a shell and offers only the commands it has. Proof, unit tests of the store and the bridge, and a journey.
- [ ] The choices look right in light and dark. Proof, screenshots.
