import { describe, expect, it, vi } from "vitest";
import type { ProcessEntry } from "./process-table.ts";
import { StopNotConfirmed, StopRefused } from "./process-tree.ts";
import { endHeld, isGone, type Hold } from "./session-process.ts";

const launched = 1_000_000;
const hold: Hold = {
  launch: "0b9d6c1e-2f3a-4b5c-8d7e-9f0a1b2c3d4e",
  sessionId: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
  folder: "/work",
  pid: 4101,
  host: 4000,
  before: launched,
  after: launched + 20,
  lost: launched + 60_000,
  timer: 500_000,
};
const claude: ProcessEntry = {
  pid: 4101,
  parent: 1,
  group: 4101,
  identity: "4101",
  started: launched,
  defunct: false,
  name: "claude",
  command: "claude",
};

const platform: NodeJS.Platform = "darwin";

function setup(entry: Partial<ProcessEntry> | null = {}) {
  const end = vi.fn(() => Promise.resolve());
  return {
    end,
    checks: {
      gone: () => end.mock.calls.length > 0,
      read: () => Promise.resolve(entry === null ? [] : [{ ...claude, ...entry }]),
      end,
      now: () => hold.lost + 1000,
      steady: () => hold.timer + 1000,
      platform,
    },
  };
}

function failing(code: string) {
  return () => {
    throw Object.assign(new Error(code), { code });
  };
}

describe("isGone", () => {
  it("believes only a missing process under a known id", () => {
    expect(isGone(4101, failing("ESRCH"))).toBe(true);
    expect(isGone(4101, failing("EPERM"))).toBe(false);
    expect(isGone(4101, () => true)).toBe(false);
    expect(isGone(0, failing("ESRCH"))).toBe(false);
  });
});

describe("endHeld", () => {
  it("ends the launched process and asks again whether it is gone", async () => {
    const { end, checks } = setup();
    expect(await endHeld(hold, checks)).toBe(true);
    expect(end).toHaveBeenCalledTimes(1);
  });

  it("lets the stop ask again whether its time is still right", async () => {
    const { checks } = setup();
    let passed = 1000;
    const allowed: boolean[] = [];
    await endHeld(hold, {
      ...checks,
      now: () => hold.lost + passed,
      steady: () => hold.timer + passed,
      end: (_, mayStop) => {
        allowed.push(mayStop());
        passed = 31_000;
        allowed.push(mayStop());
        return Promise.resolve();
      },
    });
    expect(allowed).toEqual([true, false]);
  });

  it("asks for the lost terminal process as the parent on Windows", async () => {
    const other = setup({ group: 0 });
    expect(await endHeld(hold, { ...other.checks, platform: "win32" })).toBe(false);
    expect(other.end).not.toHaveBeenCalled();
    const own = setup({ group: 0, parent: 4000 });
    expect(await endHeld(hold, { ...own.checks, platform: "win32" })).toBe(true);
  });

  it.each<[string, Partial<Hold>, Partial<ProcessEntry> | null, number, number]>([
    ["an id that never arrived", { pid: 0 }, {}, 1000, 1000],
    ["times that never arrived", { before: null, after: null }, {}, 1000, 1000],
    ["a loss too close to the launch", { lost: launched + 2020 }, {}, 1000, 1000],
    ["a missing row or unreadable table", {}, null, 1000, 1000],
    ["a start that could not be read", {}, { started: null }, 1000, 1000],
    ["a start before the launch", {}, { started: launched - 2001 }, 1000, 1000],
    ["a reused id with a later start", {}, { started: launched + 21 }, 1000, 1000],
    ["another group", {}, { group: 77 }, 1000, 1000],
    ["a clock that moved back", {}, {}, 499, 1000],
    ["a clock that moved forward", {}, {}, 1501, 1000],
    ["a check long after the loss", {}, {}, 31_000, 31_000],
  ])("signals nothing for %s", async (_, changed, entry, clock, timer) => {
    const { end, checks } = setup(entry);
    const held = { ...hold, ...changed };
    const answer = endHeld(held, {
      ...checks,
      now: () => held.lost + clock,
      steady: () => held.timer + timer,
    });
    expect(await answer).toBe(false);
    expect(end).not.toHaveBeenCalled();
  });

  it.each([new StopRefused(), new StopNotConfirmed()])(
    "keeps the hold when the stop is not certain",
    async (reason) => {
      const { checks } = setup();
      const end = () => Promise.reject(reason);
      expect(await endHeld(hold, { ...checks, end, gone: () => false })).toBe(false);
    },
  );
});
