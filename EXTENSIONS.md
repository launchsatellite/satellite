# Extensions

An extension gives you a place on Satellite's screen. It is a folder with a manifest and one or more views, each a small web page Satellite shows in a sandboxed frame, in the rail or as a tab beside your sessions. This is the contract between an extension and the Satellite that runs it, `apiVersion` `1`.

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
| `platforms` | Optional, any of `darwin`, `win32` and `linux`, each once. Left out, the extension runs everywhere |
| `views` | 1 to 20 views with distinct ids |
| `helper` | Optional, a `command` with its `args`, or one such pair under `darwin`, `win32` or `linux` |

Each view has these fields.

| Field | Rule |
| --- | --- |
| `id` | Lowercase letters, digits and dashes, at most 32 characters, starting with a letter |
| `title` | 1 to 24 characters of plain text, the name its tab shows |
| `in` | `rail` for a tab in the rail, `tab` for a tab beside the sessions |
| `page` | A relative path to an `.html` file inside the folder, its parts made of letters, digits, dots, dashes and underscores, never starting with a dot or with `_satellite/` |

Plain text means no control, direction or invisible characters and no space at either end. Satellite reads the manifest without running anything and refuses it whole when any field breaks a rule or when it holds a field this table doesn't name. An id belongs to the source that installed it first, so another repository or folder with the same id is refused.

## What a view can reach

A view loads only from its own folder. Every response carries this policy, so a page can't loosen it.

```text
default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'none';
frame-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors app://satellite
```

So bundle every script, style, font and image into the folder, with relative paths. A view has no network, no permission, no popup, no download and no navigation, and anything it asks for outside its own folder is cancelled.

A view runs in a frame with `sandbox="allow-scripts"`, so its origin is opaque. It has no cookies, local storage, IndexedDB or cache storage, and `satellite.store` is where it keeps anything. Its files are served to any page of the app that asks, so an extension's files are never secret. Keep secrets out of them. Nothing from the web reaches a view directly.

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
- **On disk.** Files live in `~/.satellite/extensions/<id>/data/`, one folder per project by its id and `shared/` for the rest, so any editor can open them. A view reaches its own extension's data alone. Removing the extension moves its data to the system Trash, so a later extension with the same id starts empty.
