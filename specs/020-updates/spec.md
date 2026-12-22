# 020 Updates

Status **In progress** · Depends on **011, 012**

## Why

A new version reaches people today only when they notice it, download it and install it over the old one, so most stay on whatever they first installed, fixes and security patches included. Now that releases are signed, Satellite can do what good desktop software does. It fetches each new version quietly, says once in the title bar that it is ready, and installs it when you quit or the moment you choose, never by itself while agents run.

## Scope

- **Every system alike.** macOS, Windows and Linux get the same behaviour, the `.dmg` and `.zip` on macOS, the installer on Windows, and the AppImage and the `.deb` on Linux. A `.deb` asks for the system password when it installs, since a system package needs it, and finds its package in the same `latest-linux.yml` as the AppImage. A build that was never packaged, `npm run dev` and the driver's runs included, never checks.
- **Checking.** Satellite checks GitHub Releases of `launchsatellite/satellite` about a minute after it starts and every 4 hours while it runs, through electron-updater with the feed written into the app when it is packaged. It reads only published releases, so a draft or a prerelease never reaches anyone, and never offers a version older than or equal to the one running.
- **Downloading.** A newer version downloads in the background at once, from the same release, over HTTPS. It installs only when its SHA-512 matches the one the release's `latest*.yml` lists, and on macOS only when it is signed by the same Developer ID as the running app. A Windows installer that carries a signature is checked against the publisher the running app was built for. A failed check or download leaves the running version alone and tries again at the next check.
- **Ready.** Once a version is downloaded, and on macOS accepted by the system's updater, the sidebar's top row shows Restart to update, a small ghost icon button with the `update` icon and a 6px volt pixel at its top right, just before Hide the sidebar. With the sidebar hidden it sits right after Show the sidebar. Its tooltip and accessible name say Satellite 0.8.0 is ready. Restart to update. Restart to update in the command menu does the same. Nothing else announces it, no toast, no notification and no dialog of its own.
- **Restarting.** Restart to update quits through the same gate as quitting. When nothing would be lost Satellite restarts at once into the new version. When a session works, a status is unknown or a process still runs, the quit question asks first, worded for a restart, Restarting stops 2 sessions mid-task. with Restart and update and Cancel. Cancel keeps the mark. The new version opens as after any quit, so Claude Code picks its conversations up again.
- **After an update.** The first time a window loads on a version newer than the one this Satellite home last ran, one toast says Satellite updated to 0.10.0. with one action, See what changed, which opens that version's release on GitHub through the link dialog. It shows once per version, since the version is recorded the moment the window loads, so dismissing it, pressing its action, letting it leave or restarting all end it. It is an ordinary toast, so it leaves by itself, takes no focus and asks nothing. A fresh install, a downgrade and a build that never updates itself show nothing, and the last of these records nothing. A home whose layout an older Satellite saved without a version counts as updated. See what changed in Satellite 0.10.0 in the command menu and See what changed in Settings, About open the same page at any time. The mark names the version that waits and the toast the version that runs, so the two never name the same one.
- **Installing on quit.** A downloaded version that was never restarted into installs when Satellite quits, and the next start is the new version.
- **Settings, Updates.** A section before About.
  - Check for updates automatically, a segmented On and Off, On by default. Off stops every check Satellite makes, so it makes no request of its own to GitHub, and Check now still works.
  - Updates, one sentence and an action. Satellite 0.7.0 is up to date. Checking for updates…, Downloading Satellite 0.8.0…, Satellite 0.8.0 is ready and installs when you quit. with Restart to update, or Satellite couldn't check for updates. with why in one more sentence, such as being offline. Check now is the small secondary button while nothing is ready.
  - What's new in 0.8.0 opens that release's notes on GitHub through the link dialog, once a version is known.
- **State.** The choice lives in `interface.json` as `updates`, `true` or `false`, and the version this home last ran as `seenVersion`, digits and dots or `null`. What was found or downloaded lives with electron-updater in the system's cache folder for the app, never in `~/.satellite`.
- **Releases.** The release workflow uploads `latest-mac.yml`, `latest.yml`, `latest-linux.yml` and every `.blockmap` beside the packages, so a download fetches only the changed blocks when it can. A release stays a draft until the maintainer publishes it, which is when it reaches people. A broken release is followed by a higher version, never replaced under the same number.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| Download quietly, install on quit or on Restart to update | Asking before each download, installing major and minor versions differently, restarting by itself | The usual pattern of desktop apps. A restart ends every running agent, so only the person chooses when, and asking about each download adds a prompt with no decision in it. Satellite is on 0.x, so version kinds would mean nothing yet. |
| electron-updater reading GitHub Releases | Electron's own updater with its hosted service, a server of our own | electron-builder already packages Satellite, electron-updater updates all three systems from the files it writes, and the public repository needs no token or server. Electron's own updater can't update the Windows installer. |
| One behaviour on every system | Only telling Windows people while their builds are unsigned | People on every system get the same app. An unsigned installer is trusted by the same HTTPS and checksum as one downloaded by hand, and signing the Windows builds adds the publisher check without changing this spec. |
| A mark in the sidebar's top row | A toast, a dialog or a notification | The top row is where the window's own controls live, a mark waits quietly until it suits you, and colour there still means state, volt for ready. |
| Restart to update through the quit gate | A dialog of its own before the restart | The quit question already counts what a restart would stop, so nothing is lost and nothing asks twice. |
| One toast after an update, with a link to the release on GitHub | Release notes drawn inside Satellite, a dialog, a card that stays until dismissed, a notification | The link needs no request and draws no remote text, so nothing a release says can reach the window. A toast takes no focus and leaves by itself, so it never sits over a terminal's last rows for long, and the command and Settings keep the page one step away afterwards. |
| The version last run as `seenVersion` in `interface.json`, recorded by the page | A file of its own, a channel that answers whether Satellite updated | The file exists, is validated and written atomically, and a newer Satellite's file is already left untouched. The page knows its own version, so no channel is added. |
| Checks on by default with an off switch | Off by default | Most people never open Settings, and security fixes should reach them. Off keeps Satellite quiet for anyone who wants that. |

## Not in scope

Release channels and prereleases in the app, staged rollouts, rolling back to an older version, signing the Windows builds, signed `latest*.yml` files, and showing release notes inside Satellite.

## Acceptance

A Satellite feature is accepted on macOS, Windows and Linux.

- [x] A packaged build checks a feed, downloads a newer version, shows the mark, the command and the Settings sentence, and offers nothing for an equal or older version. Proof, a driver run on scenario `update-ready` with the stand-in updater.
- [x] Off stops the scheduled checks, Check now still checks, and the choice comes back after a restart. Proof, the same driver run with the stand-in's log of checks, and `interface-file.test.ts` for the saved choice.
- [x] A failed check or a download whose checksum differs leaves no mark and says why in Settings. Proof, driver runs on `update-ready` with the stand-in offline and refusing a checksum, set by step `update-answer`.
- [ ] Restart to update asks the quit question, worded for a restart, while a session works, then installs. Proof, a driver run where Restart to update installs and quits, the stand-in's log, and `quit-question.test.ts` for the wording. The driver answers every quit question itself, so a person sees the question with the first release after this one, and checks that Cancel leaves an open page, such as a profile with unsaved changes, as it was.
- [x] The schedule, the states and the sentences follow the rules above. Proof, `updates.test.ts`.
- [x] A release uploads the `latest*.yml` files and the blockmaps, and each lists the packages beside it with their checksums. Proof, a manual run of the release workflow and its artifacts.
- [x] A home that last ran an older version shows the toast once, its action reaches the link dialog with that release's address, a second launch shows nothing, and a fresh home and a build that never updates itself show nothing. Proof, driver runs on scenarios `updated`, `first-run` and `default`, `what-changed.test.ts` for the comparison and the once-only rule, and `interface-file.test.ts` for the stored version.
- [ ] After a real update the toast names the new version once. Proof, a person with the first release after this one, updating from the release before it.
- [ ] An installed release updates itself to the next one, on Restart to update and on quit, keeping projects, workspaces and settings. Proof, a person on each system with the first release after this one, the `.deb` included.
