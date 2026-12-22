# 026 Usage limits

Status **In progress** · Depends on **004, 017, 019**

## Why

Agents that work side by side share one plan, and people learn it is used up when they all stop. Claude Code and Codex each know how much of the account's plan is used, but only inside a session and only when asked. Satellite shows it where it is always in view, for the account the shown project runs on, so you know before you start one more agent.

## Scope

- **The meters.** Two rows at the foot of the sidebar, above Agents, 5H and WEEK, each a bar of twenty blocks and the share used as a readout. They follow the agent session in front and the account its project runs on, your setup's or its profile's. With a terminal, a file or an extension in front they keep the last agent session used in that workspace, and with no agent session yet they follow the agent Start would open. On the Board they follow the focused tile.
- **Nearly full and full.** From 90% a row's label, bar and readout turn `sigfg`. A full one reads as the agent's name and Full until with the time it opens again, with the day when that is not today.
- **More.** Pointing at the meters names the agent, the profile when there is one, and when each limit resets. A click opens Settings, Profiles.
- **Settings, Profiles.** Each signed-in Claude Code and Codex account shows the same two bars with when they reset.
- **Nothing to show.** With Grok Build, a custom agent, a cloud copy, an account without plan limits, a project whose profile Satellite can't vouch for, a tool that doesn't answer or an answer Satellite can't read, the meters are absent. While an account is asked again its last numbers stay. A limit whose reset has passed leaves until it is read again. Satellite never guesses a number.
- **How it asks.** Satellite asks the tool itself, with the project's profile, and never reads a login, a token or the network. Claude Code 2.1.354 or newer answers `claude -p /usage` in safe mode, so the person's plugins, hooks and MCP servers stay off, saves no session and uses no tokens. Should an answer ever have reached the model, Satellite stops asking Claude Code until it restarts. Codex's app server answers `account/rateLimits/read`.
- **When it asks.** When the account in view changes, when a session finishes a turn, when the window regains focus and when Settings, Profiles opens. The meters ask at most once a minute for one account, so a turn that ends sooner is read once that minute is over. They wait while a page with a sign-in is open, and a sign-in there drops what was read before. A login changed inside a session shows from the next ask. Satellite asks one question per account at a time, account checks included. Nothing asks while no agent works and the window stays put.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| The foot of the sidebar | Beside the session tabs | Limits belong to the account and not to a tab. Tabs run out of room, and the Board, where many agents share one plan, has none. |
| Two short rows | One row with both bars, only the fuller limit | On one row the bars are too short to read, and one limit alone hides the other. |
| No profile mark on the meters | The profile's letter | The project's row already carries it, and the tooltip names it. |
| Built in, per profile | An extension | An extension runs only while its view shows, and accounts are Satellite's own part. |
| Asking the tool | Reading its login and calling the service, replacing the status line | Satellite holds no credentials, and the status line is the person's own. |
| Claude Code's printed text, read strictly | Its status line's JSON | The JSON exists only inside a session after its first answer. When the text changes the meters go, and nothing else depends on them. |
| A minute for the check to finish | Stopping it after a few seconds | Stopping Claude Code while it renews a login can sign the person out. |

## Not in scope

Warnings and notifications, limits of one model, credits and spending, switching accounts at a limit, and limits in a cloud copy or the web app.

## Acceptance

- [ ] Claude Code's and Codex's answers read into the right share and reset, and an answer that is changed, foreign, an API key's or an error shows nothing. Proof, `usage-limits.test.ts`.
- [ ] Two asks for one account share an answer for a minute, an account check and a limits check never overlap, an old Claude Code is never asked, and an answer that reached the model ends the asking. Proof, `usage-limits.test.ts`.
- [ ] The meters follow the session in front between Claude Code and Codex, show the profile's account, leave for an account with no limits, and open Settings, Profiles with the bars there. Proof, journey `profiles`.
- [ ] Usual, nearly full and full read well in light and dark. Proof, by eye on scenario `profiles`.
- [ ] Real Claude Code answers with no tokens used and running sessions stay signed in. Proof, a run on macOS.
- [ ] Real Codex answers, and both tools answer on Windows and Linux. A person checks.
