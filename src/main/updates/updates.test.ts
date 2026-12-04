import { describe, expect, it, vi } from "vitest";
import { updateState, type UpdateState } from "../../shared/bridge-contract.ts";
import type { BridgeOwner } from "../bridge/registry.ts";
import type { UpdaterEvents } from "../platform/app-updater.ts";
import { checkEveryMs, createUpdates, failureOf, firstCheckMs, manualGapMs } from "./updates.ts";

function setup(packaged = true) {
  let now = 0;
  const timers: { at: number; run: () => void; live: boolean }[] = [];
  const clock = {
    now: () => now,
    after: (ms: number, run: () => void) => {
      const timer = { at: now + ms, run, live: true };
      timers.push(timer);
      return {
        cancel: () => {
          timer.live = false;
        },
      };
    },
  };
  const advance = (ms: number) => {
    now += ms;
    for (const timer of timers.filter((one) => one.live && one.at <= now)) {
      timer.live = false;
      timer.run();
    }
  };
  let events: UpdaterEvents | undefined;
  const check = vi.fn();
  const quitAndInstall = vi.fn();
  const restart = vi.fn();
  const quit = vi.fn();
  const updates = createUpdates({
    updater: (given) => {
      events = given;
      return packaged ? { check, quitAndInstall } : undefined;
    },
    restart,
    quit,
    clock,
  });
  const shown: UpdateState[] = [];
  const owner: BridgeOwner = {
    id: 1,
    emit: (_name, payload) => {
      shown.push(updateState.parse(payload));
    },
    onGone: () => undefined,
  };
  const fire = () => {
    if (events === undefined) throw new Error("the updater was never made");
    return events;
  };
  return { updates, check, quitAndInstall, restart, quit, advance, fire, owner, shown };
}

describe("createUpdates", () => {
  it("checks a minute after start, then every 4 hours, and stops checking once turned off", () => {
    const { updates, check, advance, fire } = setup();
    updates.setEnabled(true);
    advance(firstCheckMs - 1);
    expect(check).not.toHaveBeenCalled();
    advance(1);
    expect(check).toHaveBeenCalledTimes(1);
    fire().current();
    advance(checkEveryMs);
    expect(check).toHaveBeenCalledTimes(2);
    fire().current();
    updates.setEnabled(false);
    advance(checkEveryMs * 3);
    expect(check).toHaveBeenCalledTimes(2);
  });

  it("lets Check now check while turned off, at most once every 10 seconds", async () => {
    const { updates, check, advance, fire, owner } = setup();
    await updates.handlers["updates.check"]({}, owner);
    fire().current();
    expect(() => updates.handlers["updates.check"]({}, owner)).toThrow(/just checked/);
    advance(manualGapMs);
    await updates.handlers["updates.check"]({}, owner);
    expect(check).toHaveBeenCalledTimes(2);
  });

  it("tells a watching page each state and keeps a ready version over later checks and failures", async () => {
    const { updates, fire, owner, shown, check } = setup();
    expect(await updates.handlers["updates.state"]({}, owner)).toEqual({ phase: "unchecked" });
    await updates.handlers["updates.check"]({}, owner);
    fire().found("0.8.0");
    fire().downloaded("0.8.0");
    fire().failed("net::ERR_INTERNET_DISCONNECTED");
    fire().current();
    expect(shown).toEqual([
      { phase: "checking" },
      { phase: "downloading", version: "0.8.0" },
      { phase: "ready", version: "0.8.0" },
    ]);
    expect(await updates.handlers["updates.state"]({}, owner)).toEqual({
      phase: "ready",
      version: "0.8.0",
    });
    expect(check).toHaveBeenCalledTimes(1);
  });

  it("refuses a version the release names in a form it does not expect", async () => {
    const { updates, fire, owner } = setup();
    await updates.handlers["updates.check"]({}, owner);
    fire().downloaded("0.8.0‮<b>");
    expect(await updates.handlers["updates.state"]({}, owner)).toEqual({
      phase: "failed",
      failure: "other",
    });
  });

  it("restarts only while a version is ready", async () => {
    const { updates, fire, owner, restart } = setup();
    expect(() => updates.handlers["updates.restart"]({}, owner)).toThrow(/No update is ready/);
    await updates.handlers["updates.check"]({}, owner);
    fire().downloaded("0.8.0");
    await updates.handlers["updates.restart"]({}, owner);
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it("quits anyway when the install it was asked for fails, so the window never stays without its terminals", async () => {
    const { updates, fire, owner, quit, quitAndInstall } = setup();
    await updates.handlers["updates.check"]({}, owner);
    fire().downloaded("0.8.0");
    fire().failed("a late error before any install");
    expect(quit).not.toHaveBeenCalled();
    updates.install();
    expect(quitAndInstall).toHaveBeenCalledTimes(1);
    fire().failed("Squirrel could not verify the update");
    expect(quit).toHaveBeenCalledTimes(1);
  });

  it("never checks in a build that does not update itself", async () => {
    const { updates, owner, advance } = setup(false);
    updates.setEnabled(true);
    advance(checkEveryMs);
    expect(await updates.handlers["updates.state"]({}, owner)).toEqual({ phase: "unavailable" });
    expect(() => updates.handlers["updates.check"]({}, owner)).toThrow(/doesn't update itself/);
  });
});

describe("failureOf", () => {
  it("names being offline, a checksum that differs and an app that can't be replaced", () => {
    expect(failureOf("net::ERR_INTERNET_DISCONNECTED")).toBe("offline");
    expect(failureOf("getaddrinfo ENOTFOUND github.com")).toBe("offline");
    expect(failureOf("sha512 checksum mismatch, expected abc, got def")).toBe("checksum");
    expect(failureOf("Cannot update while running on a read-only volume")).toBe("read-only");
    expect(failureOf("HttpError: 404")).toBe("other");
  });
});
