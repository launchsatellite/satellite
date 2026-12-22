# Satellite

The development environment for coding agents

Run your agents on every project at once, from one desktop app. Each task gets its own worktree, branch and sessions, so agents build side by side without stepping on each other, and you see what each one changed and what its pull request still needs.

Agents do the work. You make the calls.

## What you get

- **Every project in one window.** Add your repositories and jump between them in a keystroke. A new task is a workspace, a worktree and a branch made in one step, with your agent already started in it.
- **Real agents in real terminals.** Claude Code, Codex, Grok Build or an agent you add runs in the centre exactly as it runs anywhere else, so every feature it ships works the day it ships.
- **The full picture beside it.** The rail reads the workspace's changes, files, commits and what still blocks its pull request, and stays current while the agent works. Note lines in a diff and add every note to the agent's prompt in one paste.
- **A signal when you're needed.** Inbox shows when an agent waits on you, across all projects. The Agents page shows every live session at once, as a list or a board of live terminals.
- **The Deck.** Your own room outside every project, to ask anything, try ideas and shape Satellite itself.
- **Extensions.** Views of your own in the rail or beside your sessions. [EXTENSIONS.md](EXTENSIONS.md) shows how to build one.
- **Clean exits.** Archiving a workspace first shows what would be lost, then removes its worktree and keeps its branch.
- **Satellite Cloud, when you want it.** A project can also run in one Vercel Sandbox in your own Vercel account, so its agents keep working while your computer sleeps, and a web app in your own Vercel project follows them from any browser. It needs a Vercel account and Vercel's own command, and Settings, Cloud walks you through it.
- **Local first.** No account, no server, no telemetry. Sign-in stays with `gh` and your agents, and the cloud stays off until you connect Vercel.

A short guide walks your first project through it. [SATELLITE.md](SATELLITE.md) explains what Satellite is and why, and the [specs index](specs/README.md) shows what's built. Satellite is young and ships often.

## Install

Download the latest build from [Releases](https://github.com/launchsatellite/satellite/releases). A Satellite build is a dmg or zip for macOS (arm64 and x64), an installer for Windows (x64), or an AppImage or deb for Linux (x64), with a `SHA256SUMS.txt` and `third-party-licenses.md` beside it. macOS builds are signed with a Developer ID and notarized by Apple. Windows and Linux builds carry no signature, so Windows warns before the first open.

**Check the download.** Run the check in the folder that holds the package and `SHA256SUMS.txt`. Every line it prints ends in `OK` when the download is intact.

```sh
shasum -a 256 -c SHA256SUMS.txt --ignore-missing     # macOS
sha256sum -c SHA256SUMS.txt --ignore-missing         # Linux
```

On Windows, `Get-FileHash .\<installer>.exe` in PowerShell prints the hash to compare, ignoring case, with the installer's line in `SHA256SUMS.txt`.

**macOS.** Open the dmg and drag Satellite into Applications. It is signed and notarized, so the first open only asks whether to open an app downloaded from the internet.

**Windows.** Run the installer. SmartScreen shows "Windows protected your PC", so choose More info, then Run anyway. With Smart App Control on, Windows blocks an unsigned app it cannot vouch for and offers no way to allow that one app, only to turn Smart App Control off in Windows Security.

**Linux.** Pick the package by distribution. Ubuntu and other Debian-family systems take the deb. Every other distribution takes the AppImage.

The deb installs with `sudo apt install ./<package>.deb` and sets up everything the sandbox needs, an AppArmor profile for Satellite included.

The AppImage needs its executable bit and FUSE 2, which newer distributions leave out by default. The [AppImage guide](https://docs.appimage.org/user-guide/troubleshooting/fuse.html) names the package for each one.

```sh
chmod +x <package>.AppImage
./<package>.AppImage
```

Ubuntu 24.04 and newer limit unprivileged user namespaces, which Chromium's sandbox relies on, so the AppImage stops at start there and the deb is the way in. Never run Satellite with `--no-sandbox`. Linux builds are made and tested on Ubuntu 24.04 and need glibc 2.28 or newer.

**Update.** Satellite keeps itself current. It checks GitHub for a new version a minute after it starts and every 4 hours, downloads it quietly and shows Restart to update at the top of the sidebar. It installs when you click that or when you quit, and your projects and workspaces stay. Settings, Updates turns the checks off and checks now. A version without an updater, 0.7.0 and older, updates once by installing the new package over the old one, the way you installed it.

**Move a repository.** A project whose folder moved shows as missing, and its workspaces stay in `~/.satellite/worktrees/<project>`. Put the folder back and everything returns. To move it for good, remove the project in Satellite, run `git worktree repair` in the repository's new place, which reconnects its worktrees, and add it again. Satellite finds its workspaces once more when the folder kept its name.

**Uninstall.** Archive your workspaces in Satellite first. `~/.satellite` holds their worktrees with any uncommitted work, so deleting that folder loses the work, and each repository keeps a record of those worktrees until `git worktree prune`. Cloud copies live in your Vercel account and stay there, so remove them in Settings, Cloud first. The base sandbox and the web app stay too, in the `satellite-cloud` project, which you delete on vercel.com. Settings, Cloud shows one team at a time, so pick each team you used and do the same there.

## Run from source

With Node 24, the version in `.nvmrc`, install and start. `npm ci` also fetches Electron.

```sh
npm ci
npm run dev
```

## Working on Satellite

Satellite is built mostly by coding agents, working under the same rules as people, and contributions are welcome. [AGENTS.md](AGENTS.md) holds the rules, [CONTRIBUTING.md](CONTRIBUTING.md) explains them for people, and [specs/](specs/README.md) describes each feature before it is built.

After cloning, switch on the Git hooks.

```sh
git config core.hooksPath .githooks
```

## License

[MIT](LICENSE)
