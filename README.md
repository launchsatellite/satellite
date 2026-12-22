<div align="center">
  <a href="https://www.launchsatellite.com">
    <img alt="Satellite" src=".github/banner.webp" width="100%">
  </a>

  <h1>The development environment for coding agents</h1>

  <p>
    Run Claude Code, Codex, Grok Build or an agent of your own on every project at once.<br>
    Each task gets its own worktree and branch, and one window tells you which agent needs you.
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

When an agent asks a question, its workspace's icon turns orange and it shows up in Inbox. When one finishes, you read the diff, write notes on the lines you want changed and add them all to its prompt in one paste. Once it opens a pull request, the same window shows what still blocks the merge.

## What you get

- **One Inbox for every project.** It lists each workspace that waits on you and says why, whether that's a question, a permission or a failed check.
- **Your agents as they are.** Each one runs in a real terminal with its own interface, so a feature it ships works here the same day. You can add any agent that starts from a command.
- **The work beside the agent.** Changes, files, commits, running processes and the pull request stay current while it builds.
- **Every session on one page.** Agents shows them as a list, or as a board of live terminals you can type into.
- **Extensions.** Put a tool of your own next to your agents. It's a small web page in a sandbox, simple enough to ask an agent for. [EXTENSIONS.md](EXTENSIONS.md) has the contract.
- **A cloud that's yours.** Connect Vercel and a project can also run in your own account, so its agents keep going while your laptop sleeps and you follow them from any browser.
- **Local first.** There's no Satellite account, no server of ours and no telemetry. Sign-in stays with `gh`, your agents and Vercel.

If you use one agent in one repository, its own command line may be all you need. Satellite earns its place once you have several projects, more than one agent, or pull requests to keep up with.

## Install

| System | Download |
| --- | --- |
| macOS | [Apple silicon](https://www.launchsatellite.com/download/macos-arm64) or [Intel](https://www.launchsatellite.com/download/macos-x64) |
| Windows | [Installer, x64](https://www.launchsatellite.com/download/windows-x64) |
| Linux | [deb, x64](https://www.launchsatellite.com/download/linux-deb) for Ubuntu and Debian, [AppImage, x64](https://www.launchsatellite.com/download/linux-appimage) for the rest |

You also need Git, [GitHub's `gh`](https://cli.github.com) signed in with `gh auth login`, and the agents you want to run. Claude Code has to be 2.1.78 or newer. On first run Satellite checks `git`, `gh` and `claude` and names the step that fixes whatever is missing, then a short guide walks you through your first workspace.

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
