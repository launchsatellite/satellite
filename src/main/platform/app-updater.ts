import { appendFile, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { app, autoUpdater as systemUpdater } from "electron";
import electronUpdater from "electron-updater";
import { z } from "zod";
import { startedByDriver } from "../window/verification.ts";

export interface UpdaterEvents {
  checking(): void;
  found(version: string): void;
  current(): void;
  downloaded(version: string): void;
  failed(message: string): void;
}

export interface AppUpdater {
  check(): void;
  quitAndInstall(): void;
}

const standInScript = z.strictObject({
  answer: z.enum(["none", "ready", "offline", "checksum", "read-only"]),
  version: z.string().max(32),
});

const standInFailures = {
  offline: "net::ERR_INTERNET_DISCONNECTED",
  checksum: "sha512 checksum mismatch, expected another value",
  "read-only": "Cannot update while running on a read-only volume",
};

function standIn(file: string, events: UpdaterEvents): AppUpdater {
  const record = (line: string) => appendFile(`${file}.log`, `${line}\n`);
  return {
    check() {
      void record("check")
        .then(() => readFile(file, "utf8"))
        .then((text) => {
          const { answer, version } = standInScript.parse(JSON.parse(text));
          events.checking();
          if (answer === "none") {
            events.current();
            return;
          }
          events.found(version);
          if (answer === "ready") events.downloaded(version);
          else events.failed(standInFailures[answer]);
        })
        .catch((error: unknown) => {
          events.failed(error instanceof Error ? error.message : String(error));
        });
    },
    quitAndInstall() {
      void record("install").finally(() => {
        app.quit();
      });
    },
  };
}

function electronUpdaterFor(events: UpdaterEvents): AppUpdater {
  const { autoUpdater } = electronUpdater;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = null;
  autoUpdater.on("checking-for-update", () => {
    events.checking();
  });
  autoUpdater.on("update-available", ({ version }) => {
    events.found(version);
  });
  autoUpdater.on("update-not-available", () => {
    events.current();
  });
  if (process.platform === "darwin") {
    let fetched = "";
    autoUpdater.on("update-downloaded", ({ version }) => {
      fetched = version;
    });
    systemUpdater.on("update-downloaded", () => {
      events.downloaded(fetched);
    });
  } else {
    autoUpdater.on("update-downloaded", ({ version }) => {
      events.downloaded(version);
    });
  }
  autoUpdater.on("error", (error) => {
    events.failed(error.message);
  });
  return {
    check() {
      autoUpdater
        .checkForUpdates()
        .then((result) => {
          if (result === null) events.current();
        })
        .catch(() => undefined);
    },
    quitAndInstall() {
      autoUpdater.quitAndInstall(true, true);
    },
  };
}

export function createAppUpdater(events: UpdaterEvents): AppUpdater | undefined {
  if (startedByDriver()) {
    const file = process.env["SATELLITE_VERIFY_UPDATES"];
    return file !== undefined && isAbsolute(file) && existsSync(file)
      ? standIn(file, events)
      : undefined;
  }
  const fed = app.isPackaged && existsSync(join(process.resourcesPath, "app-update.yml"));
  return fed ? electronUpdaterFor(events) : undefined;
}
