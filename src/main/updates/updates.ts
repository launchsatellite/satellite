import {
  updateVersion,
  type UpdateFailure,
  type UpdateState,
} from "../../shared/bridge-contract.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import type { BridgeHandlers, BridgeOwner } from "../bridge/registry.ts";
import type { AppUpdater, UpdaterEvents } from "../platform/app-updater.ts";

export interface Clock {
  now(): number;
  after(ms: number, run: () => void): { cancel(): void };
}

export interface UpdatesOptions {
  updater: (events: UpdaterEvents) => AppUpdater | undefined;
  restart: () => void;
  quit: () => void;
  clock: Clock;
}

export interface Updates {
  handlers: Pick<BridgeHandlers, "updates.state" | "updates.check" | "updates.restart">;
  setEnabled(enabled: boolean): void;
  install(): void;
}

export const firstCheckMs = 60_000;
export const checkEveryMs = 4 * 60 * 60 * 1000;
export const manualGapMs = 10_000;

export function failureOf(message: string): UpdateFailure {
  if (/net::ERR_|ENOTFOUND|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN/.test(message)) {
    return "offline";
  }
  if (/sha512 checksum mismatch/i.test(message)) return "checksum";
  if (/read-only volume|translocat/i.test(message)) return "read-only";
  return "other";
}

export function createUpdates({ updater: make, restart, quit, clock }: UpdatesOptions): Updates {
  const watching = new Set<BridgeOwner>();
  let state: UpdateState = { phase: "unavailable" };
  let enabled = false;
  let timer: { cancel(): void } | undefined;
  let lastManual = -Infinity;
  let installing = false;

  const show = (next: UpdateState) => {
    state = next;
    for (const owner of watching) owner.emit("updates.changed", next);
  };
  const busy = () =>
    state.phase === "checking" || state.phase === "downloading" || state.phase === "ready";
  const versionOr = (version: string, then: (version: string) => UpdateState) => {
    const parsed = updateVersion.safeParse(version);
    show(parsed.success ? then(parsed.data) : { phase: "failed", failure: "other" });
  };

  const updater = make({
    checking() {
      if (state.phase !== "ready") show({ phase: "checking" });
    },
    found(version) {
      if (state.phase !== "ready")
        versionOr(version, (found) => ({ phase: "downloading", version: found }));
    },
    current() {
      if (state.phase !== "ready") show({ phase: "current" });
    },
    downloaded(version) {
      versionOr(version, (ready) => ({ phase: "ready", version: ready }));
    },
    failed(message) {
      console.error(`Satellite couldn't update. ${message.split("\n", 1)[0] ?? ""}`);
      if (installing) quit();
      else if (state.phase !== "ready") show({ phase: "failed", failure: failureOf(message) });
    },
  });
  if (updater !== undefined) state = { phase: "unchecked" };

  const check = () => {
    if (updater === undefined || busy()) return;
    show({ phase: "checking" });
    updater.check();
  };
  const schedule = (ms: number) => {
    timer?.cancel();
    timer = clock.after(ms, () => {
      check();
      schedule(checkEveryMs);
    });
  };

  return {
    install() {
      if (updater === undefined) {
        quit();
        return;
      }
      installing = true;
      updater.quitAndInstall();
    },
    setEnabled(next) {
      if (next === enabled || updater === undefined) return;
      enabled = next;
      if (enabled) schedule(state.phase === "unchecked" ? firstCheckMs : checkEveryMs);
      else {
        timer?.cancel();
        timer = undefined;
      }
    },
    handlers: {
      "updates.state": (_request, owner) => {
        if (!watching.has(owner)) {
          watching.add(owner);
          owner.onGone(() => {
            watching.delete(owner);
          });
        }
        return Promise.resolve(state);
      },
      "updates.check": () => {
        if (updater === undefined) {
          throw new BridgeFailure("refused", "This build of Satellite doesn't update itself.");
        }
        if (clock.now() - lastManual < manualGapMs) {
          throw new BridgeFailure("limit", "Satellite just checked. Try again in a few seconds.");
        }
        lastManual = clock.now();
        check();
        return Promise.resolve({});
      },
      "updates.restart": () => {
        if (state.phase !== "ready") {
          throw new BridgeFailure("refused", "No update is ready yet.");
        }
        restart();
        return Promise.resolve({});
      },
    },
  };
}
