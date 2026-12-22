import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { BridgeOwner } from "../bridge/registry.ts";
import { createUpdates } from "../updates/updates.ts";
import { createAppUpdater } from "./app-updater.ts";

const { downloader, systemUpdater } = await vi.hoisted(async () => {
  const { EventEmitter: Emitter } = await import("node:events");
  return {
    downloader: Object.assign(new Emitter(), {
      checkForUpdates: () => Promise.resolve({}),
      quitAndInstall: () => undefined,
    }),
    systemUpdater: new Emitter(),
  };
});

vi.mock("electron", () => ({ app: { isPackaged: true }, autoUpdater: systemUpdater }));
vi.mock("electron-updater", () => ({ default: { autoUpdater: downloader } }));

const owner: BridgeOwner = { id: 1, emit: () => undefined, onGone: () => undefined };

async function updatesOn(platform: NodeJS.Platform) {
  const resources = await mkdtemp(join(tmpdir(), "satellite-updater-"));
  await writeFile(join(resources, "app-update.yml"), "");
  vi.stubGlobal("process", { ...process, platform, resourcesPath: resources });
  const restart = vi.fn();
  const updates = createUpdates({
    updater: createAppUpdater,
    restart,
    quit: () => undefined,
    clock: { now: () => 0, after: () => ({ cancel: () => undefined }) },
  });
  await updates.handlers["updates.check"]({}, owner);
  downloader.emit("update-available", { version: "0.13.0" });
  downloader.emit("update-downloaded", { version: "0.13.0" });
  return { restart, updates, state: () => updates.handlers["updates.state"]({}, owner) };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  downloader.removeAllListeners();
  systemUpdater.removeAllListeners();
});

it("never offers a restart on macOS into a download the system's updater refused", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const { restart, updates, state } = await updatesOn("darwin");
  expect(await state()).toEqual({ phase: "downloading", version: "0.13.0" });
  downloader.emit("error", new Error("Cannot update while running on a read-only volume"));
  expect(await state()).toEqual({ phase: "failed", failure: "read-only" });
  expect(() => updates.handlers["updates.restart"]({}, owner)).toThrow(/No update is ready/);
  expect(restart).not.toHaveBeenCalled();
  expect(logged).toHaveBeenCalled();
});

it("offers the restart on macOS once the system's updater took the download, elsewhere at once", async () => {
  const mac = await updatesOn("darwin");
  systemUpdater.emit("update-downloaded");
  expect(await mac.state()).toEqual({ phase: "ready", version: "0.13.0" });
  const windows = await updatesOn("win32");
  expect(await windows.state()).toEqual({ phase: "ready", version: "0.13.0" });
});
