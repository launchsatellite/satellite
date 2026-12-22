---
name: satellite-extensions
description: "Use when changing how Satellite hosts extensions, their views, the view runtime, the store, helpers, installs from GitHub or the extension fixtures and journeys."
---

# Satellite extensions

`EXTENSIONS.md` is the contract authors build against, `apiVersion` `1`, and spec 021 says what the person sees. The Extensions section of `ARCHITECTURE.md` holds every security rule and why. This skill is where each part lives and what to keep true when you change it.

## Where it lives

| Part | Code |
| --- | --- |
| Manifest | `src/shared/extensions/manifest.ts`, one strict zod schema, read without running anything |
| Official list | `src/shared/extensions/official.ts`, the ids starting `satellite.` and their repositories |
| View messages | `src/shared/extensions/view-messages.ts`, every message between a view and its host frame |
| List file | `src/main/extensions/extension-list.ts`, `extensions.json` version 2, sources, order and approvals |
| Handlers | `src/main/extensions/extension-handlers.ts`, every `extensions.*` channel, what is served, the store queue, watches and helpers |
| Store | `src/main/extensions/extension-store.ts`, names, limits and atomic writes under `<home>/extensions/<id>/data/` |
| Icons | `src/main/extensions/extension-icon.ts` reads and checks the PNG without decoding it, `src/renderer/ui/extension-icon.tsx` draws it or the default |
| Installs | `src/main/extensions/github-install.ts` for the `gh` steps and `archive.ts` on `yauzl` for unpacking |
| Helpers | `helper-command.ts` resolves the command, `helper-question.ts` asks, `helper-process.ts` runs it on `platform/program-process.ts` |
| Origin and frames | `src/main/window/extension-protocol.ts` serves `extension://<id>/`, `view-frames.ts` holds the frame, request and clipboard rules `hardening.ts` applies |
| View runtime | `src/extension-view/view.ts` and `theme.css`, built by `scripts/extension-view-build.ts` to `out/extension-view/` and served at `/_satellite/` |
| Window | `src/renderer/extensions/`, `use-installed-views.ts` for the views, `extension-frame.tsx` for `ExtensionSlot`, `frame-host.ts` for answering a frame's calls, `view-theme.ts` for the tokens. Rail tabs sit in `src/renderer/rail/rail-tabs.tsx`, centre tabs in `src/renderer/window/use-centre-tabs.ts` and the commands in `src/renderer/window/commands/use-view-commands.ts` |
| Settings | `src/renderer/settings/extensions-section.tsx` |

## Rules that hold

- A view is untrusted. Its frame is `sandbox="allow-scripts"` and never `allow-same-origin`, the host frame names the extension from the frame it drew and never from the message, and the background process checks again that the extension is served.
- A view reaches nothing on the network, a DNS lookup included, and nothing outside its own folder. A new capability goes through `view-messages.ts`, a bridge channel with its row in `ARCHITECTURE.md` and the contract in `EXTENSIONS.md`, in the same change.
- Changing what `view.js` or `theme.css` offers changes the contract. Keep `apiVersion` `1` compatible, or raise it with the manifest schema.
- One extension's store calls run one at a time through `createStoreQueue`, reads included, and removals take a turn in that order, so a save sent on hiding lands first.
- A helper runs only with the command the person approved, never through a shell, and every GitHub update asks again.
- Installs and update checks go through `gh` with argument arrays, so the extension host makes no network request of its own.

## Proving it

- Unit tests sit beside each file in `src/main/extensions/`, `src/shared/extensions/` and `src/main/window/`, and new refusals go in `src/main/bridge/registry.test.ts`.
- `verify/extensions/` holds the folder extensions a scenario's `extensions` field installs through `verify/seed-extensions.ts`, `fixture` for the views, `helper` for the echo helper, `notepad` for the archive the `gh` stand-in serves.
- `npm run journeys -- extensions extension-helper` runs both journeys, and skill `satellite-verify` says what each asserts.
- Trash, links and copies go to the verify files under the driver, so a run never touches the real Trash, browser or clipboard.
