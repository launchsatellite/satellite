# 018 Project look

Status **Done** · Depends on **002, 005, 014, 015**

## Why

With several projects open, every row in the sidebar reads the same, a bold name over grey pixels, so finding the right project means reading. A project's own face, a pixel glyph on its colour or an image the user picks, tells projects apart at a glance wherever a workspace shows up without its project around it, in the sidebar, Inbox, Agents and the main bar. Project settings is where that face is chosen, beside the facts about the project.

## Scope

- Every project has a look, a glyph on one of seven hues, or an image of the user's own. The glyph is a 5 by 5 pattern mirrored around its middle column, drawn from the project's name and a seed, and never fewer than four cells. With nothing chosen the hue comes from the name and the seed is 0, so a new project has its own face with no setup and the same face after a restart.
- The look shows as the project tile, an 18px square with a 5px corner, the glyph in the hue on the hue at 18% in dark and 16% in light, or the image filling the tile. A 28px tile with a 7px corner leads a pinned project's plate in the sidebar, an 18px tile leads every other project's row and each Inbox item, and a 14px tile leads each Agents row and tile header, and the main bar before the project's name.
- Project settings is a page in the centre opened from the info button in the main bar, the project's menu in the sidebar, and the command menu. Its header says the project and Project settings.
  - **Icon** shows the tile at 56px and at sidebar size, with a segmented control, Glyph and Image.
  - Glyph offers the seven hues and six glyphs drawn from the name and the seeds after the one shown, Show others for the next six, and Reset for the hue from the name and seed 0. A choice applies at once.
  - Image offers Choose image…, which opens the system's file dialog for a PNG or JPEG. Satellite reads the file, takes its middle square, scales it to 128 by 128 and saves that as its own PNG. The tile then shows it, with Replace… and Remove. A file that isn't a readable PNG or JPEG, or is over 20 MB, is refused with a sentence and nothing changes.
  - **About** shows the folder's whole path as text to select with the home folder as `~`, its branch, its workspaces, the folder in the Satellite home that holds them, its open sessions and when its folder is missing or no longer a repository, that.
  - **Remove this project** keeps the removal at the foot of the page, as the project's menu in the sidebar and the command menu also offer it, after its question, as in [002](../002-shell-and-projects/spec.md).
- Looks live in `project-looks.json` in the Satellite home, one entry per project whose look was changed, and chosen images in its `project-icons` folder, named by the project's id. Removing a project forgets its look and deletes its image. Nothing is written to the project's folder.
- The hues are the project tokens of `DESIGN.md`, chosen away from the state colours, so a tile never reads as working, needs you, ready or done. They stay the same under every theme.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| A pixel glyph from the name as the face | The project's name alone, a letter on a hue, an emoji, a hue with no glyph | The name alone needs reading, a letter repeats across projects that share a prefix, an emoji brings its own colours that read as states and draws differently on each system, and a filled square is a large status pixel. The glyph is distinct with no setup and speaks the pixel the mark is made of. |
| Colour only in the tile | Project colour on lines, washes or the rows | Colour in the window means state. One small tile carries identity, so every other colour still reads as state. |
| Seven hues away from ultraviolet, signal, volt and lilac | The full spectrum | A project tile must never read as working, needs you, ready or done. |
| An image picked through the system's file dialog | A dropped file, a path typed in, the repository's own favicon | The dialog sends no path from the page, so a page can't make Satellite read a file the user didn't pick, and a repository's files are untrusted. |
| PNG and JPEG, cut to a 128px PNG in the background process | Any format, SVG, the original file kept | Electron's image reader takes PNG and JPEG on every system. An SVG can carry script, and a small PNG of Satellite's own is all a tile needs and can't grow. |
| The image sent to the page as a PNG data address | A file address or a new protocol path | The page already allows data images, the image is small and bounded, and the page never learns a path. |
| A file of looks beside `projects.json` | A field in `projects.json` | A new field would bump `projects.json`'s version, and an older Satellite would then show no projects at all. |
| Project settings, one page for the look and the facts | A dialog for the look | It has sections, so it is a page like Settings and New workspace. |

## Not in scope

The sidebar's rows, Inbox and the Agents filter around the tile belong to [002](../002-shell-and-projects/spec.md), [005](../005-inbox-and-notifications/spec.md) and [014](../014-agents/spec.md). Looks synced between machines, or kept in the repository.

## Acceptance

A Satellite feature is accepted on macOS, Windows and Linux.

- [x] A new project shows a glyph on a hue from its name, the same after a restart. Proof, scenario `two-projects` in light and dark, and `project-glyph.test.ts` on the pattern.
- [x] Choosing a hue or a glyph in Project settings changes the tile everywhere at once and survives a restart. Proof, the `projects` journey and screenshots of the sidebar, Inbox, Agents and the main bar.
- [x] Choosing an image shows it in every tile, Remove brings the glyph back, and an unreadable file is refused with a sentence. Proof, the `projects` journey with a PNG and a text file named `.png`, and `project-icons.test.ts` on the cut and the refusals.
- [x] Removing a project deletes its look and its image. Proof, `project-looks.test.ts` and the `projects` journey, which reads the looks file and the icons folder after alpha is removed.
- [x] A corrupt or newer `project-looks.json` never stops the app and leaves every project its default face. Proof, `project-looks.test.ts`.
