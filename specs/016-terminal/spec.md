# 016 Terminal

Status **Done** · Depends on **004, 009**

## Why

Some things are quicker to type than to ask for, such as a look at a log, a one-off command or a tool's own sign-in. Without a terminal that means another app and finding the worktree's folder again. Satellite opens the user's own shell as a tab beside the sessions, already in the workspace's folder.

## Scope

- Each workspace has at most one terminal, a tab in the centre that runs the user's own shell in the workspace's folder. It starts only when the user asks, with the environment Claude Code gets and none of its arguments, hooks or settings.
- The plus starts the last used agent, as New session does. The arrow beside it opens a menu with the agents ([017](../017-agent-choice/spec.md)), then a line and Terminal. Open the terminal in the command menu and Open a terminal in a workspace with no session do the same. With a terminal already open, all of them show it.
- On macOS and Linux it is the first of `$SHELL`, the account's shell and `/bin/sh` that is an absolute path to a runnable file and not `false` or `nologin`, as a login shell on macOS. On Windows it is PowerShell 7 in its usual folder under Program Files, else the Windows PowerShell that ships with the system. Neither `PATH` nor the repo is searched.
- It keeps running while something else is shown, and moves among the session tabs like any of them. Its tab shows a terminal icon and is always called Terminal, whatever title the shell sets. It is not restored after a restart, and it is one of the 16 terminals that run at once.
- Opening one never counts as starting or resuming an agent. While a workspace has a terminal and no session, the last used agent's tab stays beside it with the offer to resume or start one. Once a terminal has been opened there, nothing resumes by itself in that workspace until the window loads again, so neither that tab nor closing the terminal starts Claude Code unasked.
- It is not an agent. Agents, Needs you, notifications, the status pixels, the repo view, the guide and the main bar's next step leave it out. Send to Claude Code never types into it and asks for a session to be selected when there is one, and nothing else in Satellite types into it on its own.
- Running processes lists what it runs under the name Terminal, commands started straight from its prompt included, once they are 10 seconds old.
- Closing it and quitting ask by the rule sessions use, when Running processes lists something it runs, while it is still starting, or when that can't be known. The questions don't say Claude Code started what it didn't. Archiving its workspace or removing its repo stops it, and both count it before they ask.
- When the shell ends, the tab says so and offers a new one. An exit code is never a crash, since a shell ends with its last command's code. A signal Satellite didn't send, a start the system reports as failed and a crash of the terminal process read as stopped unexpectedly.
- After such a crash, a shell that may still run counts for the limit and in the quit question, and blocks archive and removing its repo, until its end is confirmed or Satellite closes.
- Keys go to the shell as any terminal sends them, Shift+Enter included. Images and dropped files don't paste. Pasted text leaves out line breaks at its end. One line of printable ASCII then pastes at once, and anything else asks first, a line break, a tab, an accented letter or an emoji included, so at the command line of a shell with its usual keys nothing it holds runs before Enter or a yes. A program that acts on a single key, such as a yes or no prompt, takes a pasted key like a typed one. The question shows all of it with hidden and look-alike characters marked, and starts on Cancel. Above 20,000 characters such a paste is refused with a sentence. Links ask before they open, as in a session.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| The user's shell in a tab | A panel in the rail, no terminal at all | A command's output needs the centre's width, and one strip holds everything that runs in a workspace. Leaving it out sent people to another app. |
| One per workspace | Several, splits, saved commands, a run button, shell settings | One covers the quick command. The agent still runs the rest, and the shell's own files are its settings. |
| The plus starts the last used agent and the arrow holds the rest | A plus that always asks | Starting an agent stays one click. |
| A start message of its own that names only a workspace, a size and an id | Optional fields on Claude Code's start, or a shell or folder from the page | The strict schema leaves nothing to resume or run, and the background process picks the shell and the folder. |
| Accepting that a hostile script in the page could type into a shell | Asking before each start | It can already start Claude Code and use its `!` shell. A shell makes that simpler, with no sign-in or folder trust question first, but reaches nothing more than the user can. A question at each start would be clicked away. The sandbox, the content security policy, no remote content and terminal output drawn as text are the protection. |
| Fixed PowerShell folders | Finding it on `PATH` | A `pwsh.exe` planted on `PATH` never starts. A PowerShell 7 installed elsewhere gives way to the one that ships with Windows. |
| No dropped files | Typing their paths as in a session | Those are quoted for Claude Code. A shell still runs `$(...)` inside double quotes, and quoting differs between shells, so a file's name could become a command. |
| Pasting only one line of printable ASCII without asking | A list of characters to ask about, skipping the question while bracketed paste is on, setting a locale, a preview cut short | A line break can act as Enter, a tab as the completion key, which runs `$(...)` in zsh, and a byte of a letter such as `Å` as a key that runs it in bash with no UTF-8 locale, so a page that changes what is copied could run a command. A list would miss the next one, and a locale set here reaches no remote shell. Any output can turn bracketed paste on for a program that doesn't handle it, so it proves nothing. A cut preview could hide the line that matters. |
| Counting what the shell starts itself | The rule for Claude Code, which lists only what runs below a shell it started | Here the first process is the shell, so a dev server typed at its prompt would be missed and closed without a question. |
| No saved hold after a crash | Holding it like a conversation | There is no conversation to protect. After a restart of Satellite, a surviving shell no longer blocks archive, which still checks the folder for work that would be lost. |

## Not in scope

- Restoring a terminal, its folder or its history after a restart. The shell keeps its own history.
- Choosing the shell, and `cmd`, Git Bash or WSL on Windows.

## Acceptance

- [x] The arrow's menu opens a terminal in the selected workspace's folder, a command typed there prints that folder, and choosing Terminal again shows the same shell. Proof, journey `terminal`.
- [x] A command started straight from its prompt shows in Running processes under Terminal, and closing the terminal asks first. Proof, journey `terminal` and unit tests of the listing rule.
- [x] With only a terminal open, the agent's tab still offers to start a session. Proof, journey `terminal`.
- [x] A shell that ends with an error code reads as ended, its tab offers a new one, and its output never sets a status. Proof, unit tests of the terminal sessions and journey `terminal`.
- [x] A start that asks for a shell with a resume, a first message, a program, a folder or an argument is refused and runs nothing. Proof, unit tests of the bridge.
- [x] The shell is picked from the fixed places above on each system. Proof, unit tests.
- [x] A terminal is in none of Agents, Needs you, the repo view and the status pixels. Proof, a check in the real app.
- [x] A pasted line break at the end never runs a command, and anything left but one line of printable ASCII asks first and shows all of it, whether bracketed paste is on or off. Proof, unit tests and a check in the real app.
- [x] The menu, the tab, the paste question and an ended terminal look right in light and dark. Proof, screenshots.
- [x] It works on macOS, Windows and Linux. Proof, journey `terminal` in the platforms workflow on `main`.
