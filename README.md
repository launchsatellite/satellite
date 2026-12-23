<div align="center">
  <a href="https://www.launchsatellite.com">
    <img alt="Satellite" src=".github/banner.webp" width="100%">
  </a>

  <h1>The development environment for coding agents</h1>

  <p>
    Satellite is a desktop app that runs Claude Code, Codex, Grok Build<br>
    or an agent of your own on every project at once. Each task gets its own<br>
    worktree and branch, and one window shows which agent needs you.
  </p>

  <p>
    <a href="#install"><strong>Download</strong></a>
    · <a href="https://www.launchsatellite.com"><strong>Website</strong></a>
    · <a href="https://www.launchsatellite.com/docs"><strong>Docs</strong></a>
    · <a href="https://www.launchsatellite.com/extensions"><strong>Extensions</strong></a>
  </p>
</div>

## Agents do the work, you make the calls

Say you have three tasks across two repositories. Each one becomes a workspace, made in one step with a git worktree, a branch and your agent already started in it. They build side by side, and you get on with something else.

Claude Code has a question in the first, so that workspace turns up in Inbox with an orange icon. Codex finishes the second, so you read the diff, write notes on the lines you want changed and add them all to its prompt in one paste. Once it opens a pull request, the same window shows what still blocks the merge.

## What you get

- **One Inbox for every project.** It gathers workspaces that wait on you, for an agent's question, a permission request or a pull request with failed checks, conflicts or requested changes.
- **Your agents as they are.** Each one runs in a real terminal with its own interface, so a feature it ships works here the same day. You can add any agent that starts from a command, and it reaches Inbox too if it reports its status.
- **The work beside the agent.** Changes, files, commits, running processes and the pull request stay current while it builds.
- **Every session on one page.** Agents shows them as a list, or as a board of live terminals you can type into.
- **Extensions.** Put a tool of your own next to your agents. Its views are small web pages in a sandbox, simple enough to ask an agent for, and a helper program runs only after you approve its exact command. [EXTENSIONS.md](EXTENSIONS.md) has the contract.
- **Satellite Cloud, when you want it.** A project can also run in your own Vercel account, where its agents keep working while your computer sleeps and you follow them from any browser.
- **Local first.** There's no Satellite account, no server of ours and no telemetry. Sign-in stays with `gh`, your agents and Vercel.

If you use one agent in one repository, its own command line may be all you need. Satellite helps once you have several projects, several agents at work, or pull requests to keep up with.

## Install

| System | Download |
| --- | --- |
| macOS | [Apple silicon](https://www.launchsatellite.com/download/macos-arm64) or [Intel](https://www.launchsatellite.com/download/macos-x64) |
| Windows | [Installer, x64](https://www.launchsatellite.com/download/windows-x64) |
| Linux | [deb, x64](https://www.launchsatellite.com/download/linux-deb) for Ubuntu and Debian, [AppImage, x64](https://www.launchsatellite.com/download/linux-appimage) for the rest |

You also need Git, [GitHub's `gh`](https://cli.github.com) signed in with `gh auth login`, and the agents you want to run. Claude Code has to be 2.1.78 or newer, Codex 0.172.0 and Grok Build 2.0.13. On first run Satellite checks `git`, `gh` and `claude` and names the step that fixes whatever is missing, then a short guide walks you through your first workspace.

macOS builds are signed and notarized. The Windows installer isn't signed, so Windows warns before it opens. [INSTALL.md](INSTALL.md) covers that, checksums, Linux details, updates and uninstalling.

Satellite is young and ships often. If something is missing or gets in your way, [open an issue](https://github.com/launchsatellite/satellite/issues).

## Run from source

With Node 24, the version in `.nvmrc`, install and start. `npm ci` also fetches Electron.

```sh
npm ci
npm run dev
```

## Working on Satellite

Satellite is built mostly by coding agents, working under the same rules as people, and contributions are welcome. [SATELLITE.md](SATELLITE.md) explains what it is and why, [AGENTS.md](AGENTS.md) holds the rules, [CONTRIBUTING.md](CONTRIBUTING.md) explains them for people, and [specs/](specs/README.md) describes each feature before it is built.

After cloning, switch on the Git hooks.

```sh
git config core.hooksPath .githooks
```

## License

[MIT](LICENSE)
