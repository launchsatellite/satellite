# 018 Plan

Four pull requests, merged in order, each green on its own. The reference is the round six mock the maintainer approved, kept outside the repo. Each pull request updates the spec its behaviour belongs to.

## 1. Project look and Project settings (this spec)

| Task | Files | Proof |
| --- | --- | --- |
| Glyph, hues and the default look from a name | `src/shared/project-glyph.ts`, `project-glyph.test.ts` | Unit test, mirrored, at least four cells, stable per name and seed |
| Contract for `looks.list`, `looks.save`, `looks.choose-image`, `looks.clear-image` | `src/shared/bridge-contract.ts`, `src/main/bridge/registry.test.ts` | Typecheck, refused payloads in the registry test |
| Looks file and icon folder, forgotten with the project | `src/main/looks/`, `src/main/projects/project-list.ts`, `src/main/main.ts` | `project-looks.test.ts` with corrupt, newer and removed cases |
| Image dialog with a verify answer file, decode, middle square, 128px PNG | `src/main/platform/folder-dialog.ts` or a sibling, `src/main/looks/project-icons.ts` | `project-icons.test.ts` on the cut and the refusals |
| Hue tokens and the tile | `src/renderer/styles/app.css`, `src/renderer/ui/project-tile.tsx`, `DESIGN.md` | Screenshots light, dark, a curated theme |
| Project settings page from About this repo, Icon and About sections | `src/renderer/projects/`, `src/renderer/window/app-window.tsx`, commands | `projects` journey, screenshots |
| Tile in the sidebar row, Inbox rows, Agents rows and tile headers, main bar | `sidebar.tsx`, `inbox-list.tsx`, `agents-page.tsx`, board header, `workspace-header.tsx` | Screenshots |
| Docs | `SATELLITE.md`, `ARCHITECTURE.md` (Bridge rows, home files, image decoding), `DESIGN.md`, specs index, 002's avatar decision rewritten, skills `satellite-stack` and `satellite-verify` | Read through |

## 2. Projects and Inbox in every word (specs 002 and 005)

Every word a person sees or hears says project instead of repo, and Inbox instead of Needs you, the sidebar groups, commands, pages, dialogs, toasts, notifications, the start page, the guide and accessible names. Code names and test ids stay. Journeys and scenarios that read words follow. Docs and specs describe the new words, and 002's rule that projects are called Repos is rewritten with the old choice under Rejected.

## 3. Agents filtered by project, the repo view folded in (specs 014 and 015)

- Agents gets a filter row under its header, All and one chip per project with an agent session, each chip its tile, name, most urgent pixel and session count. A click shows that project alone, Cmd or Ctrl click adds or removes one, All clears. The filter lasts the run and applies to List and Board. With one project on, the header names it. List groups by project when more than one is on.
- Board with a filter lays out only those sessions, evened out the first time, each filter keeping its own arrangement for the run.
- Show its agents, a command for the selected project, opens Agents with that project alone. The repo view and its own Grid and Focus are removed, and everything that opened it opens Agents filtered to that project instead.
- Journeys `repo-view` and others that open the repo view move to the filter.

## 4. The sidebar (specs 002 and 005)

- A workspace leads with the workspace icon, the kit's rounded frame with the state pixel inside, its frame in `sigfg` when it needs you. One square per row, the pull request number as a plain readout.
- Nesting by alignment, no connectors. A workspace's icon sits under its project's name, a nested worktree's under its workspace's name.
- No chevron column. Clicking a project row folds it, a small caret after the name shows on hover and stays while folded, and a workspace with nested worktrees folds the same way from its caret. A folded project keeps its most urgent pixel and count.
- A project row's hover shows New workspace and a menu, New workspace, Show its agents, Project settings, Move up, Move down, Remove this project.
- Inbox rows lead with the project tile and the workspace icon.
- `DESIGN.md` sidebar rows, the workspace icon in the kit, `BRAND.html` left as the reference it is.
