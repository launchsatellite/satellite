# 023 Agent work

Status **Done** · Depends on **002, 003, 004, 022**

## Why

Many people build through one lead session per project. They talk to it in the project's own folder and ask it to split the work, and its subagents do that work in worktrees of their own, often in the background. Satellite listed those worktrees two levels deep under the lead's workspace with no state, opening one showed a single sentence, and the lead's row read done while its work still ran. With this, the project's plate is the lead's place and its worktrees sit right under it, every worktree reads working while an agent works in it, and its page says who works there and leads back to the session that sent it.

## Scope

### Where agents work

- Satellite also listens to Claude Code's `SubagentStart` and `SubagentStop` hooks, beside the ones of [004](../004-claude-code-sessions/spec.md).
- Every tool event of a session, `PostToolUse` and `PostToolUseFailure`, names the agent it came from, a subagent by its `agent_id` or the session's own thread. The path it touched, `tool_input.file_path` or else `tool_input.notebook_path`, or without one the event's `cwd`, places that agent in the deepest workspace of the session's project whose folder holds the path. When that workspace is the session's own, or no workspace of the project holds the path, the event places nothing.
- A placed subagent works there until its `SubagentStop`. The session's own thread works there until its turn ends. An interrupt, a `Stop` that ends an interrupted turn, a turn that fails and the end of the session rest every agent of it, since Claude Code may send no `SubagentStop` then. A later placed event moves an agent to its new workspace, and a later event back in the session's own workspace or outside the project rests it.
- Each session keeps the place of every agent still at work and of the 16 that came to rest most recently, dropping the one at rest longest first. A session past 64 places at once, far more subagents than Claude Code runs together, drops its oldest place, so memory stays bounded. The background process sends the window, for each session, every workspace an agent of it works in or last worked in, whether one works there now, when its last placed event came or, once it stopped, when it stopped, and the last file it named, relative to that workspace's folder.
- A workspace where an agent works reads working wherever a workspace's state shows, its row's workspace icon, its project while that row is hidden and the rail's Worktrees panel, unless something there is more urgent. Inbox, Agents and the Board list sessions, so they stay as they are.
- Nothing is stored. Places live as long as their session, so a restart starts with none and the next placed event finds them again.
- Codex, Grok Build and custom agents report no subagents, so their worktrees show only what `git` and `gh` say.

### A worktree's page

- A workspace with no session of its own and nothing to resume shows one sentence about who works there, then its actions, in place of the empty pane of [004](../004-claude-code-sessions/spec.md).
- While an agent works there, An agent from `<session>` is working here., then Last step `<age>` ago, in `<file>`., or Last step `<age>` ago. when no file was named, since a tool that only read a file names it too. `<session>` is the name of that agent's session, as on its tab.
- Once no agent works there any more, The agent from `<session>` finished here `<age>` ago.
- In both, Go to `<workspace>` comes first and opens the workspace of that session with its tab shown, then Start Claude Code here with its chevron for any other agent, then Open a terminal. The age counts on the tick every row shares.
- A worktree inside another workspace's folder that no agent has worked in since Satellite opened says This worktree is inside `<workspace>`, and Satellite hasn't seen an agent work here since it opened., with Start Claude Code here first and Go to `<workspace>` second.
- Any other workspace keeps its empty pane. Starting a session in a workspace where an agent works is never questioned.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| Placing an agent by the paths its tool events name | Claude Code's `WorktreeCreate` hook, reading the terminal, a folder watch | `WorktreeCreate` replaces Claude Code's own worktree logic, so listening to it would mean owning worktree creation. The terminal is never a source of state, and a watched edit cannot say which session made it. |
| A tool's file path before its `cwd` | `cwd` alone | An edit always names its file, while what `cwd` holds inside an isolated subagent is not documented. |
| Places only in memory, per session | Storing them | They are as old as their session. A resumed session places its agents again with its next tool event. |
| A worktree's state rises to working while an agent works there | A row per subagent in Inbox, Agents or the Board | A subagent asks through its session's terminal, which already reaches Inbox, and a row per subagent is the task list Claude Code already keeps. |
| Starting a session where an agent works, with no question | A warning first | How work is split is the person's call, and the sentence already says who is there. |
| Go to the workspace of the agent's session first | Starting a session there first | The lead session is where its work is discussed, and a second session would edit the same files. |

## Not in scope

- Tasks, runs, dispatch or merges driven from Satellite. Agents split, ship and clean up their own work.
- Removing an agent's worktree. Claude Code sweeps its own, and [003](../003-workspaces/spec.md) archives only Satellite's.
- Pull request states in the sentence. The row's readout and the rail's Ready and Worktrees panels already show them.
- Subagents of Codex, Grok Build and custom agents, which report none.

## Acceptance

- [x] The hook settings of every Claude Code session hold `SubagentStart` and `SubagentStop` beside the others. Proof, `claude-launch.test.ts`.
- [x] A subagent's file event in a worktree places it there, a later event moves it, `SubagentStop` and the session's end rest it, a 17th agent at rest drops the one at rest longest while every working agent stays, and a path in the session's own workspace, outside the project or too long places nothing. Proof, `agent-work.test.ts`, `hook-listener.test.ts` and `terminal-sessions.test.ts`.
- [x] A worktree reads working on its row, on its project while folded, and in the Worktrees panel while a subagent of the lead session works there, and its page says so with the file and Go to. Proof, scenario `agent-work`, where a stand-in Claude Code places a subagent in a worktree, in light and dark, and the `agent-work` journey.
- [x] Go to opens the lead's workspace with the lead's tab shown, and `SubagentStop` turns the worktree back and its sentence to finished. Proof, the `agent-work` journey.
- [x] A worktree inside a workspace that no agent touched shows the inside sentence with Start Claude Code here first. Proof, scenario `nested-worktrees`, and `agent-here.test.ts` for which agent a page names.
