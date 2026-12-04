# 019 Profiles

Status **Done** · Depends on **004, 008, 012, 014, 016, 017, 018**

## Why

People sign in to their agents with more than one account, a work Claude Code login beside a personal one. Today every session runs as whatever the user's shell is set up with, so working on a client's repository with the work account means starting Satellite another way and hoping. A profile gives a project its own accounts, so every agent there runs as the right one, and Satellite shows which account each tool itself reports, so the user is always sure.

## Scope

- **Your setup.** The user's setup exactly as it is. Every project uses it until another profile is picked, Satellite changes nothing for it, and it carries no name or mark in the window. Until a profile exists, nothing in the window changes.
- **A profile.** A name of at most 40 characters, one of the project hues and its first letter as its mark, and four parts, Claude Code, Codex, GitHub and Commits. Each part is Same as your setup or its own. At most 10 profiles.
  - **Claude Code, own.** A folder passed as `CLAUDE_CONFIG_DIR`, which holds that login, its settings, history and plugins.
  - **Codex, own.** A folder passed as `CODEX_HOME`.
  - **GitHub, own.** A folder passed as `GH_CONFIG_DIR`, and git told to use `gh` for HTTPS sign-in to github.com, so a push goes out as that account and never as one the system keychain remembers.
  - **Commits, own.** A name and email that git uses over the repository's own.
- **Folders.** An own part gets a new folder that Satellite makes in `~/.satellite/profiles/<id>/`, or one the user already uses, chosen in the system's folder dialog. Satellite stores it once as a full path with links resolved and passes that exact text every time, since the tools key each login to it. It refuses your setup's own folders, a folder inside or around them and one another profile uses. The window shows a folder the short way, with the home folder as `~`, and the full path on hover.
- **Start with your setup's settings.** Ticked when a part becomes own, it copies once, at that moment, and never again.
  - Claude Code. `settings.json`, `CLAUDE.md`, `rules`, `skills`, `agents`, `commands`, `output-styles`, `plugins`, `keybindings.json` and the MCP servers of `.claude.json`.
  - Codex. `config.toml`, `AGENTS.md`, `prompts` and `skills`.
  - GitHub. `config.yml`.
  - Never a login, a token file, history, conversations, transcripts or caches, and never a setting that signs in for the user, `apiKeyHelper` and the sign-in keys under `env`, because that would quietly run the profile as your setup's account. A login nested inside a copied folder, `.credentials.json`, `auth.json`, `hosts.yml` or a link to one, stays behind too.
  - Links inside a copied folder stay links. `settings.json` and `.claude.json` are skipped when they are links, and the page names everything it skipped.
- **Sign in.** Opens a terminal right on the page, in the profile's own folder for that tool and with the profile's environment, running the tool's own login, `claude auth login`, `codex login` or `gh auth login --hostname github.com --web --git-protocol https`. A link it prints opens through Satellite's link question. Satellite never sees a password or token.
- **Who is signed in.** Satellite asks the tool itself, with the profile's folder. `claude auth status` gives the method and, when it reports them, the email and organisation. `codex login status` gives signed in or not. `gh auth status` gives the account. Satellite asks when Settings, Profiles, a profile's page or Project settings opens and after a sign-in ends, one question per folder at a time and never on a timer, since two processes refreshing one login together can lose it. The question after a sign-in is always a fresh one, so the account shown is the one just signed in.
- **What a session gets.** Every agent, custom ones included, the Terminal tab, Satellite's own `gh` reads for the project and the fetch that starts a new workspace get the profile's folders and commit identity. A part that is own also loses the variables that would stand in for it, `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` and `CLAUDE_CODE_OAUTH_TOKEN` for Claude Code, `OPENAI_API_KEY` and `CODEX_API_KEY` for Codex, `GH_TOKEN`, `GITHUB_TOKEN` and `GH_ENTERPRISE_TOKEN` for GitHub. The profile page shows this as a list of what is set and removed.
- **Settings, Profiles.** A section listing your setup first, with the account each tool reports, then each profile, with every part's account and folder, or Same as your setup. New profile and Edit open a page with the name, the mark and the four parts. On a new profile, Choose folder…, Sign in and What a session in the profile gets appear once it is saved, and Save keeps the page open on it.
- **Project settings.** The page stays as in [018](../018-project-look/spec.md), with a Profile section at the end, after About and before Remove this project, shown only once a profile exists. It picks the project's profile, your setup or one of the profiles, and shows the account each tool reports for it.
- **The mark.** A project on a profile carries the profile's mark on its row in the sidebar and in the Agents list. A project on your setup carries none, and neither do sessions, since a project runs one profile.
- **Switching.** Picking another profile for a project with sessions open asks once, naming how many restart and that they start new conversations, since a conversation stays with the account it ran in. Confirmed, each running tab restarts with the new profile. Either way the project's saved Claude Code sessions are forgotten and its pull request reads cleared, so nothing read as the old account shows. With nothing open, it switches at once.
- **Changing a profile in use.** Choosing a new folder for a part saves it at once, forgets the saved sessions and pull request reads of the projects on that profile and, while their sessions run, asks "Restart <profile>'s sessions?" with Restart and Later. Saving an edit that changes a part's choice, an own folder or the commits asks "Save <profile> and restart its sessions?" while sessions run. A new name or mark asks nothing.
- **Removing a profile.** Asks, saying how many running sessions restart with your setup, moves its projects to your setup and restarts those sessions, and keeps its folders on disk, naming where they are.
- **Files.** `profiles.json` holds the profiles and `project-profiles.json` which project uses which, both in the Satellite home and read through the strict, versioned file rules of `ARCHITECTURE.md`. Neither holds a token.
- **Never a guess.** When either file can't be read, was set aside or comes from a newer Satellite, Satellite starts no session, `gh` read or workspace fetch for a project it can't vouch for. A start says "Satellite can't read your profiles, so it won't start this with a guess. Open Settings, Profiles.", or "This project's profile is gone. Pick one in Project settings, then start again." when a project's recorded profile is gone, and Ready reads as unavailable. Settings, Profiles names the file and why. The app itself keeps running.
- **Copy and principle 5.** The copy can carry the user's own secrets, such as a header in an MCP server's settings. Satellite copies them byte for byte into a folder only the user can read and never shows, stores elsewhere or sends them, and principle 5 in `SATELLITE.md` names this copy.
- **Codex's account.** Its email and plan come from Codex's app server, which Codex calls experimental. When it doesn't answer, Satellite shows Signed in or Signed out from `codex login status`.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| One folder per tool and account, through each tool's own variable | Switching one login in place, a token kept by Satellite, Codex's `--profile` | Each tool documents its variable as the way to keep accounts apart. Switching in place changes every open session at once, a token breaks principle 5, and Codex's profiles change settings, never the login. |
| A profile per project | A profile per session | A project never runs two accounts, so the mark needs only the project row. |
| Your setup untouched and unmarked, parts Same as your setup unless made own | A Default profile with its own mark, every profile setting every tool | Most people never make a profile and should see Satellite exactly as before. One work login shouldn't mean a second GitHub and Codex setup. |
| Copy your setup's settings once | Keeping them in sync by links | Claude Code writes to its own settings, so a link would carry work changes into the personal setup. |
| Ask the tool who is signed in | Reading `.credentials.json`, `auth.json`, `hosts.yml` or the keychain | Those hold tokens. The tools' status commands report the account without one. |
| Ask on open and after sign-in | Ask before every start, block a start on another account | Each profile has its own folder and the sign-in variables are removed, so another account needs the user to sign it in there. Asking on every start would race running sessions for the login. |
| One confirmation that restarts sessions on a switch | Sessions keep the old profile and carry a mark | A project never runs two accounts at once, and the window stays clean. |
| Two files beside `projects.json` | Fields in `projects.json` | A new field would bump its version, and an older Satellite would then show no projects. |
| Refuse to start a project's tools when its profile can't be read | Falling back to your setup | The account must never be a guess. A fallback would quietly run a client's work as the personal account. |
| Signing in through a terminal on the profile's page | A Terminal tab in a workspace | A profile belongs to no workspace, and the page reads the new account the moment the sign-in ends. |

## Not in scope

Profiles for tools other than Claude Code, Codex and `gh`, SSH keys per profile, syncing settings between profiles, a profile per session, and Codex's desktop app, which ignores `CODEX_HOME`.

## Acceptance

A Satellite feature is accepted on macOS, Windows and Linux. Accounts are proven with stand-ins that report a given account, never with real ones.

- [x] A project on your setup starts every agent with exactly today's environment, and with no profile made the sidebar and Project settings look as before. Proof, the tests "your setup returns the environment unchanged" and "a session on your setup starts with today's environment", and journey `profiles`, whose first step finds no mark and no Profile section.
- [x] A project on a profile starts Claude Code, Codex, a custom agent and the Terminal tab with that profile's folders and commit identity, with the sign-in variables of its own parts removed. Proof, the `profileOverlay and applyOverlay` tests, "a session in a profile project starts with the overlay", and journey `profiles`, where each stand-in logs exactly Work's `CLAUDE_CONFIG_DIR` and none of Claude Code's sign-in variables though the app started with `ANTHROPIC_API_KEY`, and the shell prints Work's folder and an empty key.
- [x] Satellite's own pull request reads for that project use the profile's GitHub folder. Proof, journey `profiles`, where the `gh` stand-in's read has no `GH_CONFIG_DIR`, then Work's once its GitHub is its own.
- [x] Start with your setup's settings copies the listed files and never a login, history, `apiKeyHelper` or sign-in key under `env`. Proof, the `copying your setup` tests on a sample folder, "never copies a login nested in a copied folder, or a link to one" and "skips a settings.json that is a link and never follows it out of the folder" among them.
- [x] Settings, Profiles and Project settings show the account each stand-in reports, and Signed out with Sign in when it reports none. Proof, journey `profiles`, Work signed out and then showing `work@example.com`, and screenshots of scenario `profiles` in light and dark of Settings, Profiles, a new profile, Work's page and Project settings on Work.
- [x] Sign in runs the tool's login in a terminal on the page with the profile's folder. Proof, "a sign-in starts the tool's login in the profile folder with its overlay" and journey `profiles`, where the stand-in's login signs Work in.
- [x] Switching a project with open sessions asks, restarts them in the new profile and forgets the saved Claude Code session. Cancel changes nothing. Proof, journey `profiles`, switching back to your setup, the test "forgets that project's saved sessions and pull request reads and touches no other project", and a scenario `profiles` run where Cancel left the project on Work.
- [x] A corrupt or newer `profiles.json` or `project-profiles.json` never stops the app, and Satellite refuses to start a project's tools rather than guess its account. Proof, the profile store tests on a corrupt, set aside and newer file and on a gone profile, and "a session in a project whose profile can't be read is refused and starts nothing".
- [ ] Two Claude Code folders keep two logins on macOS, Windows and Linux. Proof, a manual check with two real accounts by the maintainer, recorded in the pull request.
