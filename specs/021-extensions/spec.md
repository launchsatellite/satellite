# 021 Extensions

Status **In progress** · Depends on **012, 013, 015**

## Why

Every developer works a little differently, and the things they keep beside their agents differ too, a list of what is next, their issues, a simulator, a dashboard. Today each of those lives in another window. Agents already act on any service through MCP, so what they can't give you is a place on your screen. Extensions are that place. A developer adds a view of their own to the rail or as a tab beside their sessions, built as a small web page with any tools they like, and it looks like Satellite in every theme. When a view needs real power, it brings a helper the person approves by its exact command. Satellite stays thin and opinion free, and each person brings the opinions they want.

## Scope

### What an extension is

- **A folder** with `satellite-extension.json`, one or more views and, when it needs one, a helper. `EXTENSIONS.md` at the root of this repository is the contract for authors, the manifest, the messages, the theme and the limits, and the starter repository `launchsatellite/satellite-extension-template` is how authors begin.
- **The manifest.** `apiVersion` `1`, `id` as a lowercase dotted name of at most 64 characters such as `acme.issues`, `name` of at most 24 characters, `version` as semver, `description` of at most 140 characters, an optional `icon` as a PNG path inside the folder, optional `platforms` from `darwin`, `win32` and `linux`, `views` and an optional `helper`. Each view has an `id`, a `title` of at most 24 characters, `in` as `rail` or `tab`, and `page` as a path inside the folder. Satellite reads the manifest without running anything, validates it once with a strict schema and refuses any field it doesn't know, a newer `apiVersion`, or a page outside the folder. An id belongs to the source that first installed it, so another repository or folder with the same id is refused, and ids starting `satellite.` come only from the official list.
- **A view** is a web page shown in a sandboxed frame inside the window, served from the extension's own address, `extension://<id>/`, through a protocol confined to the extension's folder. It has no network, its own folder alone, no preload, no `window.satellite`, every permission denied but writing the clipboard after a press in it, no navigation, no popups and no downloads. It runs on an opaque origin with no browser storage, and reaches Satellite only through messages to the window, which checks that each comes from that view's own frame.
- **A helper** is a program the extension brings, run only after the person approves its exact command. It is described in Helpers below.

### What a view gets

A small script, `/_satellite/view.js`, and a stylesheet, `/_satellite/theme.css`, that Satellite serves at every extension's origin, so they always match the running app.

- **Theme.** `theme.css` holds the four fonts and parts that mirror Satellite's own, buttons, inputs, rows, checkboxes, chips, menus, status pixels and the tab look, all drawn from the app's tokens. `view.js` sets every app token, `--bg` to `--shadow` with the paired grounds, as CSS variables on the page, plus `--ground`, the rail's `win` or the centre's `bg` for where the view sits, which `theme.css` paints the page in. It sets `data-theme` to `light` or `dark`, and updates them live with every theme change, curated themes included. A view that wants its own look leaves them out.
- **`satellite.context`.** The selected project's id, name and folder, and the workspace's name, folder and branch, with an event whenever they change. In the Deck ([022](../022-deck/spec.md)) the project and the workspace are both named Deck, with its folder and no branch.
- **`satellite.store`.** `read`, `write`, `list` and `remove` of the extension's own files, each for the selected project, for a project the view names by its id, or shared across projects, with an event when a file changes on disk. Naming the project lets a save started before a switch land in the note it was typed in. The extension is always the one whose frame sent the call, never one the message names.
- **`satellite.copy`.** Puts text on the clipboard with the browser's own clipboard, which works only within a few seconds of a press inside that view's own frame, so a view can't replace the clipboard behind the person's back.
- **`satellite.open`.** Asks to open an `http` or `https` address, which Satellite shows in the link dialog it uses everywhere else, with Cancel first, the person's own yes. It never replaces a link dialog already showing, and once the person cancels, that view can't ask again until it is shown again.
- **`satellite.helper`.** `send` and an event for messages, present only when the extension declares a helper.

### Where views show

- **The rail.** The rail's title row becomes named tabs. Workspace comes first and is the rail exactly as it is today, its label still the place it shows, and every rail view of an extension that is on follows by its title, in the order set in Settings. A tab is at most 92px wide, ends in an ellipsis and shows its whole title in a tooltip. Tabs that don't fit go under a chevron at the end of the row, a menu of every rail view in order. Picking one there takes the last visible place, so the shown view always has a visible tab. The view fills the rail below the row. The shown rail tab is one choice for the whole window and comes back after a restart, so switching workspace keeps Notepad open on that project's note. A folded or hidden rail behaves as today and shows the same tab when it opens again. A tab whose extension is turned off or removed gives way to Workspace.
- **The centre.** A view with `in` `tab` opens as a tab after the sessions, the terminal and the file and diff tabs, from the tab strip's plus menu after Terminal, or from the command menu. Its tab carries the `extension` line icon, a rounded square, never a state pixel, and one copy of each view opens per workspace. These tabs close with the workspace and don't come back after a restart.
- **The command menu.** Show followed by the view's title for every rail view, Open followed by the title for every centre view, and Reload this view while one is shown.
- **Lifetime.** A view loads when it is shown and unloads when it is hidden or closed. Before it unloads, Satellite tells it and waits until it answers or a second passes, so a save it starts on hiding lands first. A frame navigates only within its own extension's origin, so a view can't load another extension. A view that fails to load says so in its place, with Reload.

### Helpers

- **Declared.** `helper` in the manifest names a `command` and `args`, or one per system under `darwin`, `win32` and `linux`. The program is either a path inside the extension's folder or a bare name found on `PATH` such as `node`. A shell, an absolute path outside the folder, a network path or a relative path that leaves the folder is refused, using the same program rules as custom agents.
- **Approved.** Turning on an extension with a helper asks once in a system dialog, Turn on <name>?, with the source, the version, the views it adds and the exact program and arguments with the folder it runs in, a warning that the helper runs with your permissions, and Cancel as the answer Enter gives. The approved command is recorded, with a program inside the folder recorded by its path within the folder. Any later difference in program or arguments turns the extension off until it is approved again, and so does every update of an extension with a helper, since the code a command runs changes with its files. A folder install asks again only when its command changes, since its folder is the author's own.
- **Running.** Satellite starts the helper when the first view of its extension is shown and stops it with its whole process tree when the last one goes or Satellite quits. It runs in the extension's folder with the same environment the selected project's agents get, its profile's variables included, and `SATELLITE_EXTENSION_DATA` set to the extension's data folder, never through a shell. Selecting a project on another profile restarts it with that profile's variables, so its account is never a guess. It speaks JSON lines on stdin and stdout, at most 1 MiB a line. Satellite passes the extension's views' messages to it and its messages to every view of that extension, and sends it the context first and on every change. Its stderr goes to the main log with the extension's id. It opens no port of Satellite's making, and the documented way is stdio alone.
- **Ending.** A helper that exits tells its views, which offer Restart. Satellite restarts it after a crash at most three times a minute, and starts on showing a view don't count.
- **Keys.** Satellite holds no credentials. The documented way for a helper to sign in is the system browser with OAuth, PKCE and a loopback redirect it serves itself, or a login command the person runs in the Terminal tab, with the token kept in the system keychain by the helper.

### Installing

- **Settings, Extensions.** A section after Agents. From Satellite lists the official extensions first, Notepad from `launchsatellite/satellite-notepad-extension` for now, each with one switch that installs it from its latest release when first turned on. Then every installed extension, its icon, its name with a grey `check` mark when official, where it came from, its version, where its views show, Helper when it has one, an On and Off switch and a menu with Check for updates, Show in Finder, or Explorer or Files, and Remove…. Add from GitHub and Add from a folder sit at the top, and a rail view's order follows its row, moved with Move up and Move down.
- **Icons.** An extension's icon is a PNG in its folder, made at 256 by 256 pixels. Satellite reads it without running anything, takes it only as a square PNG of at most 100 KiB between 64 and 1024 pixels a side, and the window draws it as an image in a 32px tile with a 9px corner. Without one, or with one it can't take, and for an official extension not yet installed, the tile is the default, a 5 by 5 pixel frame around one pixel in `dim` on `hover` with a `line` edge, the `extension` icon drawn in pixels, never a project hue. Rail tabs stay names alone.
- **Listing.** The GitHub topic `satellite-extension` marks a repository as an extension. The extensions page of launchsatellite.com lists every public repository with it that isn't a fork or archived, has a valid manifest on its default branch and a latest release holding `extension.zip`, with its icon, name, description and stars, refreshed about once an hour and searchable by name and description. Repositories that misuse the topic are left out, and a listing is never a review.
- **From GitHub.** Takes `owner/repo` and an optional tag, the latest release when empty. Satellite runs `gh release download` for the release's `extension.zip`, runs `gh attestation verify` against that repository and the release's tag and refuses an archive that wasn't attested by a workflow of that repository running on that tag, then unpacks it into a fresh folder with regular files only, no links, at most 2000 entries, 20 MiB per file and 100 MiB in all, every path checked to stay inside. It records the repository, the tag and the archive's SHA-256. Satellite makes no network request of its own, since `gh` does the fetching.
- **From a folder.** Points at a folder on disk for building an extension, without copying it. Its row says Local and offers Reload, and the manifest is read again at every load, so a changed helper asks again.
- **Updates.** Opening Extensions checks each GitHub install for a newer release at most once an hour, and its row offers Update to <version>. An update installs only on that press, through the same checks, and asks again when it changes the helper. Nothing updates by itself.
- **Never from a project.** A repository, a synced folder or a download can't add or turn on an extension. Only Settings does.
- **Platforms.** An extension whose `platforms` leaves out the running system shows in Settings as not available here and stays off.

### Data

- **Where.** Each extension keeps its data in `~/.satellite/extensions/<id>/data/`, one folder per project by its id and `shared/` for the rest. Installed files sit beside it in `~/.satellite/extensions/<id>/<version>/`, and the list lives in `~/.satellite/extensions.json`.
- **Writing.** Satellite writes for the view, to a temporary file then a rename, so a crash leaves the old file or the new one. A name is a plain file name ending in `.md`, `.json` or `.txt` of at most 64 characters, a file at most 1 MiB, and an extension's data at most 50 MiB and 1000 files. A view reaches its own extension's data alone.
- **Changes on disk.** Satellite watches the data folder of every extension with a view shown and tells its views when a file changes outside them.
- **Removing.** Removing a project moves each extension's folder for it to the system Trash, and the remove question says so in one line. Satellite first hides every view showing that project, so their hide saves are sent, then the move waits in each extension's store order behind writes already received and holds that order until the folder is in the Trash, so none lands after it, and the store refuses that project from then on. A repository that moves is removed and added again as a new project, so its notes wait in the Trash and the new project starts empty. Removing an extension moves its installed files and all its data to the Trash. A folder install's own folder is left where it is.

### Notepad, the first official extension

`launchsatellite/satellite-notepad-extension`, built on the template.

- One markdown note per project in the rail, `note.md` in the project's data folder, so Open in Finder shows a file any editor opens.
- An editor on CodeMirror 6 with live preview. Markdown renders as you type, and its marks show only on the line the cursor is on. Headings, emphasis, strikethrough, inline and fenced code, quotes, lists, task lists with checkboxes that toggle on click, links and rules, following GitHub flavoured markdown.
- Saves half a second after typing stops and when the view hides, each save naming the project its text belongs to, so switching project mid-save never writes into another note. The store handles one extension's requests in the order they were sent, reads included, and finishes every write it was sent even once the view is gone. So a save sent on hiding always lands, the newest text sent is what stays on disk, and a note opened again while its save is still running reads the saved text. A change made on disk reloads only while nothing typed is unsaved, otherwise the typed text wins and is saved over it.
- Links open through `satellite.open`. No agent action, and copying is the way to hand text over.
- Drawn only with Satellite's tokens and parts, so it matches every theme.
- Its icon is three lines of text in pixels, dark on amber.

### The starter repository

`launchsatellite/satellite-extension-template`, a GitHub template repository.

- A working rail view in TypeScript with Vite, relative asset paths, `theme.css` and `view.js` typed through `types/satellite.d.ts`, the manifest and an `icon.png` to replace, the default's look at 256 pixels.
- A README step to add the topic `satellite-extension`, so the extension is listed.
- A `README.md` that takes an author from Use this template to an extension running in Satellite, an `AGENTS.md` and `CLAUDE.md` so an agent can build one, and `LICENSE`, `CONTRIBUTING.md` and `SECURITY.md` matching this repository.
- A CI workflow that builds and tests every pull request, and on a `v*` tag builds `extension.zip`, attests it with `actions/attest` and attaches it to a draft release, the person publishing it, with immutable releases on.
- A guide to the best practice, the design rules for looking native, escaping data as text, keeping state in `satellite.store`, small bundles, and when a helper is worth it.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| Views as sandboxed pages, helpers as approved programs | Plugins whose code runs inside the app, a WebAssembly runtime | A page in a sandboxed frame can't reach the machine, so most extensions need no trust at all. Code inside the app can't be sandboxed, and a WebAssembly runtime draws no interface. |
| A sandboxed frame with scripts allowed and an opaque origin, its files served from `extension://<id>/` | A separate native view over the window, an origin per extension with browser storage | A frame sits inside the layout, folds with the rail and stacks under menus. An opaque origin has no browser storage at all, so `satellite.store` is the one place a view keeps anything itself and its limits hold there. An origin with storage would let a view fill the disk past them. What a view hands its approved helper is the helper's to keep. |
| No network for views | Hosts a view declares and the person approves | A view with no network can't send what it holds anywhere, notes included, not even in the name of a host it looks up, and can't reach services on the machine. Anything from the web goes through a helper. |
| Rail views as named tabs in the title row, with an overflow menu | Stacked panels, an icon strip on the edge | Workspace stays as it is, each view gets the rail's height, and names read without guessing, as agent tabs do. Stacked panels fight Changes and Files for height, and a strip adds a column of icons. |
| The command menu for rail tabs | New shortcuts | Shortcuts that take Option would need new shortcut rules, and the command menu already reaches everything. |
| Install through `gh`, checked by attestation and pinned by SHA-256 | Downloads of Satellite's own, a hosted store, a checksum file in the release | `gh` is signed in and does the network. An attestation proves the archive came from the repository's own workflow, which a checksum beside it can't, and the pin shows any change. Nothing is hosted. |
| Updates only on Update | Automatic updates | Auto-update is how a compromised author account reaches every machine at once. |
| Helpers over stdio, started and stopped by Satellite | Helpers opening a port | No other page or app can reach a helper, the kind of hole localhost servers keep opening. |
| An optional PNG icon drawn by the window, with one default | A required icon, SVG, an icon per theme, decoding in the background process | An optional icon keeps every manifest written so far valid. A PNG decodes as an image alone, where an SVG is a document that can carry script, and the sandboxed window decodes it, never the background process, which runs with the person's full power. One image on its own ground reads in both themes, as the app icon does. The default is the `extension` icon in pixels, so an icon-less extension never borrows a project's hue or Satellite's own mark. |
| Listing by the GitHub topic `satellite-extension`, checked for a manifest and a release | A list in a repository that authors send pull requests to, every repository with the topic | A topic needs no review queue and no server of ours, and the checks keep empty or broken repositories out. Install still checks the attestation, so a listing grants no trust. |
| Interpreters allowed for helpers, shells refused | Compiled programs only, any program | A helper's arguments are fixed and approved, so `node helper.js` can be shown as it runs. A shell would run text that was never shown. |
| Data per project in Satellite's home, moved to the Trash with its project | Files in the repository, data kept forever, deleted at once | The repository stays untouched, nothing builds up unseen, and a removal by mistake is undone from the Trash. |
| Extensions in Satellite, with a code editor only inside an extension and views loading only their own folder | No plugins at all, no editor of any kind, no web content | The rejected rows held while nothing could be added safely. Views can't reach the machine or the web, helpers run only as approved, and Satellite itself still has no commit box, reply form or code editor. Principles 4 and 5 and the Decisions rows on custom agents, read-only files and the pull request view change with the first pull request that ships the host. |
| Re-asking on every update of an extension with a helper | Re-asking only when its command changes | The command `node helper.js` stays the same while `helper.js` changes, so only a fresh yes after each update matches what the dialog claims. |
| Helpers on the selected project's profile | Helpers on your setup alone | A helper that runs `claude` or `gh` would otherwise use the wrong account in a client's project. |
| Official extensions in their own repositories, installed on first use | Bundled in the app | One copy of each, one install path for all, and fixes that ship without a Satellite release. |
| The contract in `EXTENSIONS.md` here, the guide in the starter | One document in the starter | The contract changes with the app that implements it, while the guide is about building and releasing. |

## Not in scope

Offering a helper's tools to agents through a Satellite MCP, a preview tab for a local dev server, an extension store or search, ratings, extensions on the Board, views on the Settings page, an extension changing Satellite's own interface outside its tabs, typing into an agent or the terminal, and extension shortcuts.

## Acceptance

A Satellite feature is accepted on macOS, Windows and Linux.

- [ ] A folder extension shows its rail view as a tab after Workspace and its centre view from the plus menu, with the app's tokens in light, dark and Dracula. Proof, a driver run on scenario `extensions` with the fixture extension, screenshots in each theme.
- [ ] A view can't fetch, open a window, navigate, download, use a permission or reach another extension's origin or `app://satellite`, and its messages are refused when they come from another frame. Proof, the fixture's hostile view in journey `extensions`, which reports each attempt, and `extension-protocol.test.ts`.
- [ ] The store reads and writes per project and shared, refuses a bad name, a big file or a full folder, and reports a change made on disk. Proof, `extension-store.test.ts` and the journey.
- [ ] Overflow, the tooltip and the order follow the rules above at 300px and 440px of rail. Proof, a driver run with six fixture views.
- [ ] A helper asks before it first runs, runs with the approved command only, receives context, passes messages both ways, restarts at most three times a minute and ends with its process tree. A changed command turns it off and asks again. Proof, journey `extension-helper` with the stand-in helper and the notices file.
- [ ] Install from GitHub refuses an archive without a valid attestation, a link inside, a path that climbs out or one over the limits, and installs a good one pinned by its SHA-256. Proof, `archive.test.ts` and a driver run with the `gh` stand-in.
- [ ] Removing a project or an extension moves its data to the Trash and says so first. Proof, the journey with the stand-in Trash file.
- [ ] Notepad installed from its first release keeps one note per project, renders live preview, toggles tasks, saves, and reloads an outside edit. Proof, a person on each system, and the notepad repository's own tests.
- [ ] The starter builds, tests and releases an attested `extension.zip` from a tag, and a new repository made from it runs in Satellite following its README alone. Proof, a run of its release workflow and an install of the result.
