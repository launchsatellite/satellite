# Install

The [README](README.md#install) has a download for each system. This page holds the rest, from checking a package to removing Satellite cleanly.

## Packages

The latest release on [GitHub](https://github.com/launchsatellite/satellite/releases/latest) holds a dmg and a zip for macOS (arm64 and x64), an installer for Windows (x64) and an AppImage and a deb for Linux (x64), with a `SHA256SUMS.txt` and `third-party-licenses.md` beside them. macOS builds are signed with a Developer ID and notarized by Apple. Windows and Linux builds carry no signature, so Windows warns before the first open.

## Check the download

Run the check in the folder that holds the package and `SHA256SUMS.txt`. Every line it prints ends in `OK` when the download is intact.

```sh
shasum -a 256 -c SHA256SUMS.txt --ignore-missing     # macOS
sha256sum -c SHA256SUMS.txt --ignore-missing         # Linux
```

On Windows, `Get-FileHash .\<installer>.exe` in PowerShell prints the hash to compare, ignoring case, with the installer's line in `SHA256SUMS.txt`.

## macOS

Open the dmg and drag Satellite into Applications. It is signed and notarized, so the first open only asks whether to open an app downloaded from the internet.

## Windows

Run the installer. SmartScreen shows "Windows protected your PC", so choose More info, then Run anyway. With Smart App Control on, Windows blocks an unsigned app it cannot vouch for and offers no way to allow that one app, only to turn Smart App Control off in Windows Security.

Satellite runs the native Windows installs of Claude Code, Codex and Grok Build. An npm install starts through a batch file, which Satellite doesn't run.

## Linux

Pick the package by distribution. Ubuntu and other Debian-family systems take the deb. Every other distribution takes the AppImage.

The deb installs with `sudo apt install ./<package>.deb` and sets up everything the sandbox needs, an AppArmor profile for Satellite included.

The AppImage needs its executable bit and FUSE 2, which newer distributions leave out by default. The [AppImage guide](https://docs.appimage.org/user-guide/troubleshooting/fuse.html) names the package for each one.

```sh
chmod +x <package>.AppImage
./<package>.AppImage
```

Ubuntu 24.04 and newer limit unprivileged user namespaces, which Chromium's sandbox relies on, so the AppImage says so and quits there, and the deb is the way in. It does the same on any system that blocks them or lacks the `unshare` command, and whenever Satellite is started with `--no-sandbox` or with `ELECTRON_DISABLE_SANDBOX` set. A menu entry made from an older AppImage can still add `--no-sandbox`, so remove it there or make the entry again. Your projects and workspaces stay in `~/.satellite` and open in the deb. Linux builds are made and tested on Ubuntu 24.04 and need glibc 2.28 or newer.

## Update

Satellite keeps itself current. It checks GitHub for a new version a minute after it starts and every 4 hours, downloads it quietly and shows Restart to update at the top of the sidebar. It installs when you click that or when you quit, and your projects and workspaces stay. Settings, Updates turns the checks off and checks now. A version without an updater, 0.7.0 and older, updates once by installing the new package over the old one, the way you installed it.

## Move a repository

A project whose folder moved shows as missing, and its workspaces stay in `~/.satellite/worktrees/<project>`. Put the folder back and everything returns. To move it for good, remove the project in Satellite, run `git worktree repair` in the repository's new place, which reconnects its worktrees, and add it again. Satellite finds its workspaces once more when the folder kept its name.

## Uninstall

Archive your workspaces in Satellite first. `~/.satellite` holds their worktrees with any uncommitted work, so deleting that folder loses the work, and each repository keeps a record of those worktrees until `git worktree prune`. Cloud copies live in your Vercel account and stay there, so remove them in Settings, Cloud first. The base sandbox and the web app stay too, in the `satellite-cloud` project, which you delete on vercel.com. Settings, Cloud shows one team at a time, so pick each team you used and do the same there.
