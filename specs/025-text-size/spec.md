# 025 Text size

Status **In progress** · Depends on **011, 015**

## Why

Satellite's text is 11 to 13px, small for someone with low vision or on a dense display who reads it all day. The keys every browser and editor uses for this make everything in the window larger or smaller.

## Scope

- Zoom in, Zoom out and Actual size are commands in the command menu. They change everything in the window at once, the terminals, the diff and extension views included, and work over a dialog too.

  | Command | macOS | Windows and Linux |
  | --- | --- | --- |
  | Zoom in | Cmd+Plus | Ctrl+Plus |
  | Zoom out | Cmd+Minus | Ctrl+Minus |
  | Actual size | no key | Ctrl+0 |

- Zoom in takes the `+` of every layout, with Shift or without, the unshifted `=` and the `+` of the numeric keypad. Zoom out and Actual size take the keypad's `-` and `0` too. Where a layout puts the `+` on a digit, a tile on the Board keeps that key while it has one.
- On macOS the View menu holds Actual Size, Zoom In and Zoom Out.
- There are six sizes, 91%, 100%, 110%, 120%, 131% and 144%. A command at the end of the range changes nothing.
- The size comes back after a restart.
- A larger size leaves the layout less width, so the rail folds under 1100px of what is left, as it does in a narrow window. The smallest window, 960 by 600, holds the largest size.
- The top rows follow the size. macOS keeps its window buttons at their own size, centred in the sidebar's top row, and the rows keep the same room for them. The window controls overlay on Windows and Linux grows and shrinks with the row.
- Pinch and Ctrl with the wheel change nothing.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| Electron's zoom of the whole page | Scaling only the text | The layout is drawn in pixels, so larger text alone would overflow its rows. Zoom raises the page's pixel ratio, which the terminal and the editor already follow, and an extension view scales with the page without its author doing anything. |
| Half a zoom level a step, about 10% | A whole level, 20% | It is the step of Electron's own zoom menu items, and 20% skips the size many people want. |
| 144% as the largest | Chromium's 500% | The smallest window is then 666px wide for the page, and the narrowest sidebar, the centre and the folded rail need 644px. One more step would not fit. |
| 91% as the smallest | Chromium's 25% | It draws the 11px labels at 10px, the smallest text Apple's guidelines allow on macOS. One more step would draw them at 9px. |
| The size in Chromium's own storage, in the `app-data` folder, brought back inside the limits at every load | Version 15 of `interface.json` with a size field | That file's schema is strict, so even an optional field needs a new version, and a Satellite that reads only version 14 would then start with a fresh layout it does not save. |
| Electron's default zoom mode, one size per origin | The isolated mode, one size per window | Only the default mode is stored. Satellite has one window, and no other page loads from its origin. A second window from that origin would share the size. |
| One function in the background process sets every size | The zoom roles of Electron's menu | The roles go to Chromium's limits and never tell the page, so the top rows would not follow. |
| Ctrl without Shift on Windows and Linux | Ctrl+Shift, like most commands | These are the keys people know there. The terminal sends nothing for Ctrl with `+`, `=` or `0`, nor with `-` where it has its own key, while Ctrl+Shift+Minus is undo in a shell and stays with the terminal. On a French PC keyboard the `-` sits on the 6, so Ctrl with that key no longer reaches the terminal. |
| No key for Actual size on macOS | Cmd+0 | Cmd+0 opens the Deck. |
| No setting in Settings | A slider or a select | Three commands cover it, and the shortcuts are listed in Settings already. |

## Not in scope

A size for the terminal or the code alone. The web app, where the browser's own zoom does this. While an extension view holds the keyboard, Satellite's shortcuts don't reach the page, these included, and on macOS the View menu's keys still work.

## Acceptance

A Satellite feature is accepted on macOS, Windows and Linux.

- [x] The shortcuts zoom with the keyboard in a terminal, Shift and Minus change nothing, and Zoom in runs from the command menu. Proof, a driver run on `mixed-changes` on macOS.
- [x] Each layout's plus, both zeros and both minuses match on every system, the German `=` on Shift+0 stays with the Deck, and Ctrl+Shift+Minus, Ctrl+Insert and any key with Alt match nothing. Proof, `src/renderer/commands/shortcuts.test.ts`.
- [x] A level outside the limits is brought back inside them, and a step from the end stays there. Proof, `src/main/window/zoom.test.ts`, and a driver run on macOS that starts with a stored level of 6 and of -6 and reads 144% and 91%.
- [x] The size comes back after a restart, the button in the top row stays clear of the traffic lights' room at it, and Zoom out brings the actual size back. Proof, journey `frame`.
- [x] A terminal, a diff, Settings and an extension view draw right at 91%, 100% and 144%, in light and dark, at 960, 1024 and 1440 wide, with nothing past the window's edge. Proof, driver runs on `mixed-changes` and `extensions` on macOS.
- [x] Pinch and Ctrl with the wheel change nothing. Proof, both sent through the protocol in a driver run on macOS.
- [ ] The traffic lights sit centred and clear of everything at the smallest and the largest size, and the View menu's items work, with the keyboard in an extension view too. Proof, a person on macOS, since a quiet window shows no menu or frame.
- [ ] The shortcuts, the overlay's height and the size after a restart on Windows and Linux. Proof, journey `frame` there, and a person for the overlay.
