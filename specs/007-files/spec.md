# 007 Files

Status **Done** · Depends on **003**

## Why

Sometimes the user needs to read the code as it is, not as it changed. Files is a fast reader for the workspace, and agents stay the only way to change it.

## Scope

- Files is the rail's last panel ([015](../015-layout/spec.md)) and always shows. Its header says how many files are uncommitted. A tree of the workspace folder as it is on disk, like a code editor's explorer. Files that git ignores are dimmed, changed files carry their Git letter, and each file and folder has an icon for its kind.
- Folders load when opened, so large repositories stay fast.
- Open a file by clicking it, or by name with one shortcut and fuzzy matching.
- Files open read-only with syntax highlighting. Several can stay open as tabs, remembered per workspace.
- The tree and open files update when an agent changes them on disk.
- Images are shown. Other binary files and very large files show a sentence instead.
- The panel holds Find a file, on Cmd+F, above the tree. A file opens as its own read-only tab in the centre's strip beside the sessions, apart from the one diff tab, and still shows with the panel folded or the rail hidden. Open folders, at most 16 in each workspace, stay open for the rest of the run.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| Read-only | Editing and file operations | Agents write. See `SATELLITE.md`. |
| Open folders kept for the run only | Saving them in a file, closing them on every switch | Moving between workspaces keeps your place, and a restart starts from a short tree. |
| Copy lines from the file and paste them into the prompt | A button and a key that type a reference to the selected lines | People who need a few lines copy and paste them into the prompt, so a button, a command and a shortcut for it are not worth their place. |
| The tree in the rail, an opened file in the centre | Tree and file side by side in the centre | Claude Code keeps the centre, and a file is read beside it as a tab. |

## Not in scope

Diffs belong to spec 006.

## Acceptance

- [x] Files is the rail's last panel, with its tree in the rail and an opened file in the centre's strip. Proof, the `files` journey and the agent looking at the real window in light and dark.
- [x] A folder is still open after another workspace was shown, and a file opens by name while the panel is folded. Proof, the `files` journey.
- [x] The tree shows tracked, untracked and ignored files, with ignored ones dimmed and an icon for each kind. Proof, scenario `mixed-changes`.
- [x] Open by name finds a file deep in the tree. Proof, the driver.
- [x] A file changed on disk updates in its open tab. Proof, journey `files`.
- [x] No path from the interface can read outside the workspace folder, including through a symlink. Proof, unit tests on the path check.
- [x] Typing in an open file changes nothing. Proof, the driver.
