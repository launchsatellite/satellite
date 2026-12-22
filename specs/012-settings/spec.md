# 012 Settings

Status **In progress** · Depends on **002, 005, 010, 011**

## Why

The theme and notifications change only through commands nobody discovers, and nothing shows what is chosen right now. People look for settings at the top right of the window and under the standard shortcut, and find nothing. Once settings exists, every choice Satellite already offers, and the state behind it, sits in one place a click or a key away.

## Scope

- A Settings page that takes the whole window, its sections in a left column under Back to work and the content one readable column of cards under headlines, scrolling when the window is short. A section's row scrolls to it, and the column marks the section being read. Every change applies at once and is saved the way it is saved today, in `interface.json`, with no Save button and no Done, apart from the agents section, whose form saves through a system question. Back to work, Escape and the shortcut again close it. Sessions keep running behind it, and a workspace that starts needing you while it is open shows as a toast.
- **Appearance.** The theme as one choice, System, Light, Dark or a curated theme (spec 013), showing the current one.
- **Notifications.** On or Off as one segmented choice showing the current one, with text saying they only come when a workspace needs you and the window is out of sight, and that the system's own notification settings for Satellite still decide whether they show. Under it Answer cards, On or Off the same way, saying a card at the bottom right lets you answer an agent you can't see in its own terminal and that Inbox fills either way (spec 005).
- **Agents.** The custom agents, with Add an agent, Edit and Remove, which asks once more in its row. [017](../017-agent-choice/spec.md) owns what they are. Escape leaves the form before the page.
- **Tools.** The check of git, the GitHub CLI and Claude Code, each with its found version or its problem and the existing fix text, the ready count and Check again, the same rows and the same `tools.check` channel the check card uses.
- **Guide.** Show the guide, which closes Settings and starts the guide as the command does, unavailable with a sentence until a project is added.
- **Keyboard shortcuts.** A read-only list of every command that has a shortcut, read from the command registry, with each key drawn for this system.
- **About.** Satellite and its version, the MIT licence, where the third-party notices ship, and See what changed, which opens the running version's release, Open the repository and Read the security policy, each opening through the link dialog that confirms and checks the address.
- Other specs own the rest, [Cloud](../024-cloud/spec.md), [Extensions](../021-extensions/spec.md), [Profiles](../019-profiles/spec.md) and [Updates](../020-updates/spec.md).
- Entry points. Open settings, an icon button in the sidebar's footer with its tooltip and accessible name, the command Open settings in the command menu, Cmd+Comma on macOS and Ctrl+Comma on Windows and Linux, and on macOS the app menu's Settings… item between About and Hide, which shows ⌘, and asks the page to open it.
- The theme and notification commands stay, and the page and the commands read and write the same state, so each shows what the other chose.
- Focus moves to Back to work on open and returns to where it was on close. While it is open every command stays available, the window behind it is inert, its top rows stop being a drag area and the guide card steps aside.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| A page across the whole window | A dialog over the window, a settings window, a page in the centre | A page gives the sections room and a way to jump between them, keeps the window one window and lets a needs you through, and the overlay rule keeps dialogs for one quick decision (spec 015). |
| Ctrl+Comma on Windows and Linux, Cmd+Comma on macOS | Ctrl+Shift+Comma like every other command | Ctrl+Comma is the standard there, the Linux desktop guidelines name it for preferences, and the terminal has no code for it, so it never reaches Claude Code and taking it costs nothing. |
| The version built into the page from `package.json` | A new bridge channel that answers the version | The packaged app takes its version from the same file, and a constant gives a hostile page nothing new. |
| The Settings… item in the macOS app menu shows ⌘, but leaves the key to the page, and a click sends the `window.settings` event | A menu accelerator that catches the key | The page's shortcut matcher stays the one place keys run commands, so the key behaves the same on every system and in every quiet run. |
| On or Off for notifications, plus a sentence about the system | The system's own permission state | Electron reads no notification permission on macOS, so showing it would need a new capability that still could not be honest. |
| The tool check rows shared by the card and the page | A second check view | One component and one channel, so the two never disagree. |

## Not in scope

The column widths and the hidden sidebar, which the window and spec 011 already own. The system's notification permission. A way to open the third-party notices file, which the app does not carry inside its archive. Settings for Claude Code, which are the user's own.

## Acceptance

A Satellite feature is accepted on macOS, Windows and Linux.

- [x] The sidebar button, the command and the shortcut open Settings as a page across the window, Escape closes it and focus returns to where it was. Proof, journey `settings` for the shortcut and Escape, and scenario `settings` in light and dark.
- [x] A workspace that starts needing you while Settings is open shows as a toast. Proof, scenario `needs-permission` with Settings opened while alpha's Claude Code turns to ask.
- [x] Each section shows its current value, the theme and notifications change at once, survive a relaunch and stay in step with their commands. Proof, journey `settings`, which reads the theme and notifications shown, Dracula taking the window at once, both saved and both kept after a relaunch.
- [x] The tools section shows each tool's version, and Check again checks again. Proof, journey `settings`, which reads git's and Claude Code's versions and the gh account, and sees Check again run gh again.
- [x] The shortcut list holds exactly the commands with a shortcut, with the keys for this system. Proof, scenario `settings` on macOS, its list read against the shortcuts in `src/renderer/window/commands/`, `app-window.tsx` and `zoom-commands.ts` beside it, and `src/renderer/commands/shortcuts.test.ts` for the keys on each system.
- [x] About opens the repository and the security policy only through the link dialog. Proof, journey `settings` for the security policy.
- [x] Settings holds inside the window at 960 by 600 in light and dark. Proof, scenario `settings` at 960 by 600 in light and dark.
- [x] Ctrl+Comma without Shift and the comma's physical key on another layout match on Windows and Linux. Proof, `src/renderer/commands/shortcuts.test.ts`.
- [ ] The macOS app menu's Settings… item opens Settings, and the button sits clear of the window controls on Windows and Linux. Proof, a person on each system, since a quiet window shows no menu or frame.
