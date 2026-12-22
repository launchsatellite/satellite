# Extensions

An extension puts your own tools on Satellite's screen, right beside your agents. It is a folder with a manifest and one or more views, each a small web page Satellite shows in a sandboxed frame, in the rail or as a tab beside your sessions. This is the contract between an extension and the Satellite that runs it, `apiVersion` `1`.

## The folder

```text
satellite-extension.json
index.html
assets/…
```

The manifest sits at the top of the folder, and every page and file a view loads sits inside it. Satellite serves the folder at the extension's own address, `extension://<id>/`, and `/` serves `index.html`. Paths under `/_satellite/` belong to Satellite and are served from the app's own files, so an extension's own `_satellite` folder is never reached.

## The manifest

`satellite-extension.json` is JSON of at most 64 KiB.

```json
{
  "apiVersion": 1,
  "id": "acme.issues",
  "name": "Issues",
  "version": "1.0.0",
  "description": "Your open issues beside your agents.",
  "icon": "icon.png",
  "platforms": ["darwin", "win32", "linux"],
  "views": [{ "id": "list", "title": "Issues", "in": "rail", "page": "index.html" }]
}
```

| Field | Rule |
| --- | --- |
| `apiVersion` | `1`. A higher number asks for a newer Satellite |
| `id` | A lowercase dotted name of at most 64 characters, such as `acme.issues`. Each part starts with a letter and holds letters, digits and dashes. Ids starting `satellite.` belong to Satellite's official extensions |
| `name` | 1 to 24 characters of plain text |
| `version` | A semver version, such as `1.2.0` or `2.0.0-beta.1` |
| `description` | At most 140 characters of plain text, empty allowed |
| `icon` | Optional, a relative path to a `.png` file inside the folder, with the same rules as a view's `page` |
| `platforms` | Optional, any of `darwin`, `win32` and `linux`, each once. Left out, the extension runs everywhere |
| `views` | 1 to 20 views with distinct ids |
| `helper` | Optional, a `command` with its `args`, or one such pair under `darwin`, `win32` or `linux`, as Helpers below says |

Each view has these fields.

| Field | Rule |
| --- | --- |
| `id` | Lowercase letters, digits and dashes, at most 32 characters, starting with a letter |
| `title` | 1 to 24 characters of plain text, the name its tab shows |
| `in` | `rail` for a tab in the rail, `tab` for a tab beside the sessions |
| `page` | A relative path to an `.html` file inside the folder, its parts made of letters, digits, dots, dashes and underscores, never starting with a dot or with `_satellite/` |

Plain text means no control, direction or invisible characters and no space at either end. Satellite reads the manifest without running anything and refuses it whole when any field breaks a rule or when it holds a field this table doesn't name. An id belongs to the source that installed it first, so another repository or folder with the same id is refused.

## The icon

The icon is the extension's face in Settings and on the extensions page of launchsatellite.com. Make it a square PNG of 256 by 256 pixels, at most 100 KiB, filling the whole square, since Satellite rounds its corners. One image serves the light and the dark themes, so give it its own ground rather than a transparent one. Satellite reads it without running anything and takes only a square PNG between 64 and 1024 pixels a side, which the window draws as an image. Without an icon, or with one it can't take, the extension wears Satellite's default, a pixel frame around one pixel on a neutral tile.

Official extensions, the ones whose id starts `satellite.`, share one icon family and one view layout, drawn in the Official extensions section of [DESIGN.md](DESIGN.md).

## The runtime

Load the runtime and the stylesheet first in every page.

```html
<link rel="stylesheet" href="/_satellite/theme.css" />
<script src="/_satellite/view.js"></script>
```

`view.js` gives the page a frozen `window.satellite`.

| Member | What it does |
| --- | --- |
| `apiVersion`, `extensionId`, `viewId` | The contract version, `1`, and which view this page is |
| `context()`, `onContext(listener)` | The selected project's id, name and folder and the workspace's name, folder and branch, either `null` when nothing is selected. In the Deck both are named Deck, with the Deck's folder and a `null` branch. The branch is also `null` on a detached HEAD and until Satellite has read it, and `onContext` runs once the context changes |
| `theme()`, `onTheme(listener)` | `{ type, tokens }`, the theme Satellite shows, with `tokens.ground` the colour of the place the view sits in |
| `store` | Read, write, list and remove the extension's own files, below |
| `copy(text)` | Puts text on the clipboard |
| `open(url)` | Asks to open an `http` or `https` address in the browser |
| `onHide(listener)` | Runs before the view unloads |
| `helper` | The helper's messages, below, or `null` when the manifest declares none. It is set once `context()` answers |

Every call answers a promise. A refused call rejects with an error whose `code` is `invalid`, `no-project`, `limit`, `not-found`, `refused` or `failed`, and whose message is a sentence a person can read. Every `on` function answers a function that stops listening.

- **Theme.** `theme.css` holds the four fonts and parts that match Satellite's own, `sat-button` with `sat-primary`, `sat-ghost`, `sat-danger` and `sat-small`, `sat-input`, `sat-textarea`, `sat-row` with `is-selected`, `sat-checkbox`, `sat-chip`, `sat-menu` with `sat-menu-item` and `sat-divider`, `sat-pixel` in each state, and the text styles `sat-heading`, `sat-label`, `sat-dim`, `sat-mono` and `sat-empty`. `view.js` sets every token as a CSS variable, such as `--bg`, `--fg` and `--accent`, plus `--ground`, the colour of the place the view sits in, `--win` in the rail and `--bg` in the centre. `theme.css` paints the page in `--ground`, so a view continues Satellite's surface around it, and a container of your own floats on it in the colours you give it. `view.js` also sets `data-theme` to `light` or `dark` on the root, and updates them live with every theme change.
- **Copy.** `copy` writes plain text with the browser's own clipboard, which works only within a few seconds of a press inside the view's own frame. A call from a load, a timer long after a press, or a press anywhere else in Satellite is refused, and a view can never read the clipboard.
- **Open.** `open` shows the address in Satellite's link dialog, with Cancel first, and needs no press. It is refused while a link dialog is already showing, and once the person cancels a view's link, that view can't ask again until it is shown again.
- **Hiding.** Before a view unloads, on a reload, when its extension is turned off, updated or removed and when Satellite quits or its window closes too, Satellite calls the `onHide` listeners and waits until they all settle, or one second, so a save started there lands. Store calls made then without a project go to the project the view was showing. Keep that work small.

## What a view can reach

A view loads only from its own folder. Every response carries this policy, so a page can't loosen it, beside `Connection-Allowlist: (response-origin)`, which stops link hints and WebRTC from even looking up another host's name.

```text
default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'none';
frame-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors app://satellite
```

So bundle every script, style, font and image into the folder, with relative paths. A view has no network, no permission but writing the clipboard after a press, no popup, no download and no navigation, and anything it asks for outside its own folder is cancelled.

A view runs in a frame with `sandbox="allow-scripts"`, so its origin is opaque. It has no cookies, local storage, IndexedDB or cache storage, and `satellite.store` is where it keeps anything. Forms are blocked too, so a `<form>` never submits. Use plain buttons and handle their clicks and keys in the view. Its files are served to any page of the app that asks, so an extension's files are never secret. Keep secrets out of them. Nothing from the web reaches a view directly.

## The store

`satellite.store` keeps an extension's own files, written by Satellite on the view's behalf.

```ts
await satellite.store.write("note.md", "# Next");
const note = await satellite.store.read("note.md");
const shared = await satellite.store.list({ shared: true });
```

- **Places.** A call works on the selected project's folder, or on the shared folder with `{ shared: true }`. `{ project: id }` names another project Satellite knows, so a save started before a switch lands where it was edited, and an unknown id fails with `not-found`. Without a selected project, a call for a project fails with `no-project`.
- **Names.** A plain file name matching `^(?=.{1,64}$)[a-z0-9][a-z0-9._-]*\.(md|json|txt)$`, so at most 64 characters, with no folders. Names Windows keeps for devices, such as `con.txt` or `nul.md`, are refused there.
- **Limits.** A file holds at most 1 MiB of UTF-8, and an extension holds at most 50 MiB and 1000 files across every project and the shared folder. A write over a limit fails with `limit`.
- **Calls.** `read` answers the text or `null` for a missing file, `write` replaces the whole file, `list` answers the names in order and `remove` succeeds when the file is already gone.
- **Safe writes.** Satellite writes to a temporary file and renames it, so a crash leaves the old text or the new one, never half of either. An extension's calls run one at a time in the order they are made, so a read after a write sees it, and a write Satellite received finishes even when the view closes.
- **Changes on disk.** `onChange` reports `{ name, shared, project }` when a file changes outside the view while the view is shown, such as an edit in another app. A write the view made itself is never reported back.
- **On disk.** Files live in `~/.satellite/extensions/<id>/data/`, one folder per project by its id, the Deck's included, and `shared/` for the rest, so any editor can open them. A view reaches its own extension's data alone. Removing the extension moves its data to the system Trash, so a later extension with the same id starts empty, and removing a project moves each extension's folder for it there too.

## Helpers

A helper is a program the extension brings for what a view can't do, such as reaching the web or running a tool. It runs only after the person approves its exact command.

```json
"helper": { "command": "node", "args": ["helper.js"] }
```

- **The command.** `command` is a path inside the folder, such as `./bin/helper` or `bin/helper.exe`, or a bare name Satellite finds on the `PATH`, such as `node`. A full path, a network path or a path that leaves the folder is refused, on Windows anything but an `.exe` or `.com` too, and so is any shell or program that starts others, such as `sh`, `bash`, `cmd`, `pwsh`, `env` or `xargs`, by its name and by the file it really is. Interpreters such as `node`, `python` or `deno` run, since their arguments are fixed and shown. A helper that names other systems only keeps the extension off here.
- **Approval.** Turning on an extension with a helper asks in a system dialog, Turn on <name>?, with the version, where it came from, its views, every word of the command and the folder it runs in, and Cancel as the answer Enter gives. Satellite records the command as declared, so a program inside the folder by its path within the folder. A changed program or argument turns the extension off until the person approves it again, and so does every update from GitHub, since the code a command runs changes with its files. Satellite asks right after it adds or updates an extension that would otherwise be on, and Cancel leaves it off. A folder extension asks again only when its command changes.
- **Running.** Satellite starts the helper when the first view of its extension shows and stops it with its whole process tree when the last one goes, the extension turns off or Satellite quits. It runs in the extension's folder, never through a shell, with the environment the selected project's agents get, its profile's variables included, plus `SATELLITE_EXTENSION_DATA`, the extension's data folder. It gets no `SATELLITE_PROJECT`, `SATELLITE_WORKSPACE` or `SATELLITE_PORT`, since one helper serves every workspace and its context names the place. Selecting a project on another profile restarts it, so a helper that runs `gh` or `claude` always uses the right account.
- **Messages.** Standard input and standard output carry JSON lines, at most 1 MiB a line. Satellite first writes `{"kind":"context","context":…}` with what `context()` answers and writes it again on every change, then `{"kind":"message","message":…}` for each `satellite.helper.send(message)`. Every line the helper prints is one message, delivered to every view of the extension that is shown and ready through `onMessage`. A line printed before a view is ready never reaches it, since Satellite keeps nothing, so a view asks its helper for what it needs once it starts. A line that isn't JSON is dropped, and a longer one stops the helper. Standard error goes to Satellite's log with the extension's id. Exit when standard input closes, and end your own children before you exit, since on Windows Satellite can't find them once the helper is gone.
- **Ending.** A helper that exits by itself starts again, at most three times a minute. After that it stays stopped, `onExit` listeners run, and `satellite.helper.restart()` starts it again, such as from a Restart button. When Satellite can't tell which profile the selected project uses, it stops the helper and `onExit` listeners run too. `send` and `restart` then reject with a sentence that says what to fix, so show the person that message. A view that opens while its helper is stopped hears no `onExit`, and its first `send` answers the reason. The helper starts again by itself once a profile is picked, and its next message is the sign that it runs.
- **Signing in.** Satellite holds no credentials and opens no port for a helper. To sign in, open the system browser with OAuth, PKCE and a loopback redirect the helper serves itself, or ask the person to run a login command in a Terminal tab, and keep the token in the system keychain.

```ts
await satellite.context();
const { helper } = satellite;
helper?.onMessage((message) => render(message));
await helper?.send({ ask: "issues" });
```

| Member | What it does |
| --- | --- |
| `send(message)` | Sends any JSON value to the helper. Rejects with `refused` and the reason while the helper isn't running and `limit` while it isn't reading |
| `onMessage(listener)` | Runs for every line the helper prints, parsed |
| `onExit(listener)` | Runs when the helper stopped and stays stopped |
| `restart()` | Starts the helper again. Rejects with `refused` and the reason when it can't start |

## Releasing

Add from GitHub installs `extension.zip` from a release of your repository, the latest or the tag the person names, through their own `gh`. The archive holds the folder's files at its top, regular files and folders only, at most 2000 entries, 20 MiB per file and 100 MiB in all, and a workflow of that same repository running on that same tag on a runner GitHub hosts must attest it, as `actions/attest` does, so a file attached by hand is refused. A file its owner can execute in the archive stays executable once installed, which a helper of your own such as `./bin/helper` needs on macOS and Linux, so zip it on one of them with its mode set. Satellite pins the archive by its SHA-256, checks for a newer release at most once an hour while Settings shows Extensions, and installs one only when the person presses Update.

Raise `version` in the manifest with every release and tag it the same, such as `v1.2.0`. Satellite orders versions as semver does, prereleases included, and Update installs only a version newer than the one the person has, since an older one may not read what the newer one saved. A tag that isn't a version, such as `nightly`, is offered whenever it changes, and the manifest's version decides. Naming a tag in Add from GitHub installs that release even when it is older.

## Listing

The extensions page of launchsatellite.com finds extensions on GitHub by the topic `satellite-extension`. Add the topic to your repository and it shows there, with its icon, name, description and stars, once it has all of these.

- A public repository that isn't a fork or archived.
- A valid `satellite-extension.json` at the top of its default branch.
- A latest release holding `extension.zip`, as Releasing says.

The page refreshes its list about once an hour and searches it by name and description. It reads the icon from the path in the default branch's manifest, and shows the default without one. A repository that misuses the topic is left out. A listing is no review. What protects a person is the same at every install, the attested archive, the sandboxed views and the helper they approve.
