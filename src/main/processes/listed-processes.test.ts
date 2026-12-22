import { describe, expect, it } from "vitest";
import {
  fixtureNow,
  psMacos,
  tableWindows,
  runsOutsideTheFixtures,
} from "../platform/process.test-fixture.ts";
import { parsePsTable, parseWindowsTable } from "../platform/process-table.ts";
import {
  listedProcesses,
  minimumAgeMs,
  ownedProcess,
  rootSlackMs,
  type SessionRoot,
} from "./listed-processes.ts";

runsOutsideTheFixtures();

const project = "6f1c2a7e-3b4d-4c5e-9f60-718293a4b5c6";
const rootStart = Date.UTC(2026, 10, 21, 10, 0, 0);

function root(
  pid: number,
  options: { session?: string; workspace?: string; spawnedAt?: number; shell?: boolean } = {},
): SessionRoot {
  return {
    session: options.session ?? "first",
    workspace: { projectId: project, workspace: options.workspace ?? "main" },
    pid,
    spawnedAt: options.spawnedAt ?? rootStart,
    shell: options.shell ?? false,
  };
}

function row(pid: number, parent: number, time: string, command: string): string {
  return `${String(pid)} ${String(parent)} ${String(pid)} S Sat Nov 21 ${time} 2026 ${command}`;
}

const macos = parsePsTable(psMacos);

function ids(table: ReturnType<typeof parsePsTable>, roots: readonly SessionRoot[], now: number) {
  return listedProcesses(table, roots, now, 200).owned.map((listed) => listed.entry.pid);
}

function startOf(pid: number): number {
  const started = macos.find((entry) => entry.pid === pid)?.started;
  if (started === undefined || started === null) throw new Error(`no start for ${String(pid)}`);
  return started;
}

describe("listedProcesses", () => {
  it("lists the command under the agent's shell and not the shell, the session's program or its helpers", () => {
    expect(ids(macos, [root(4100)], fixtureNow)).toEqual([4201, 4402]);
  });

  it("lists and stops what a terminal's own shell starts, but never Claude Code's own helpers", () => {
    const table = parsePsTable(
      [
        row(4100, 1, "10:00:00", "zsh"),
        row(4101, 4100, "10:01:00", "node"),
        row(4102, 4101, "10:01:01", "node"),
      ].join("\n"),
    );
    const started = table.find((entry) => entry.pid === 4101)?.started ?? 0;
    const stoppable = (pid: number, shell: boolean) =>
      ownedProcess(table, [root(4100, { shell })], pid, started, fixtureNow)?.entry.pid;
    expect(ids(table, [root(4100, { shell: true })], fixtureNow)).toEqual([4101]);
    expect(stoppable(4101, true)).toBe(4101);
    expect(stoppable(4100, true)).toBeUndefined();
    expect(ids(table, [root(4100)], fixtureNow)).toEqual([]);
    expect(stoppable(4101, false)).toBeUndefined();
  });

  it("lists only the topmost process of a chain", () => {
    const listed = listedProcesses(macos, [root(4100)], fixtureNow, 200).owned;
    expect(listed.map((item) => item.entry.pid)).not.toContain(4202);
    expect(listed[0]?.subtree.map((entry) => entry.pid)).toEqual([4201, 4202, 4203]);
  });

  it("waits until a process is 10 seconds old", () => {
    expect(ids(macos, [root(4100)], fixtureNow)).not.toContain(4301);
    expect(ids(macos, [root(4100)], fixtureNow + 6000 - 1)).not.toContain(4301);
    expect(ids(macos, [root(4100)], fixtureNow + 6000)).toContain(4301);
    expect(minimumAgeMs).toBe(10_000);
  });

  it("skips a defunct process and one with no readable start", () => {
    expect(ids(macos, [root(4100)], fixtureNow)).not.toContain(4401);
    const unreadable = parsePsTable(
      psMacos.replace("Nov 21 10:06:01 2026     node", "Foo 21 10:06:01 2026     node"),
    );
    expect(ids(unreadable, [root(4100)], fixtureNow)).toEqual([4201]);
  });

  it("finds nothing for a process whose parent is gone", () => {
    expect(ids(macos, [root(4100)], fixtureNow)).not.toContain(5000);
  });

  it("drops a link to a parent that started after its child", () => {
    const windows = parseWindowsTable(tableWindows);
    const session = root(3100, { spawnedAt: 1795255200000 });
    const listed = listedProcesses(windows, [session], 1795255501000 + 60_000, 200).owned;
    expect(listed.map((item) => item.entry.pid)).toEqual([3201]);
    expect(listed[0]?.subtree.map((entry) => entry.pid)).toEqual([3201]);
  });

  it("lists under the first shell however deep the session's program sits", () => {
    const table = parsePsTable(
      [
        row(7000, 1, "10:00:00", "cmd /c claude.exe"),
        row(7001, 7000, "10:00:01", "claude"),
        row(7002, 7001, "10:01:00", "bash -c serve"),
        row(7003, 7002, "10:01:01", "node server.js"),
      ].join("\n"),
    );
    expect(ids(table, [root(7000)], fixtureNow)).toEqual([7003]);
  });

  it("never counts the session's own root as a shell above, even when it is a shell", () => {
    const table = parsePsTable(
      [row(100, 1, "10:00:00", "zsh"), row(101, 100, "10:00:01", "node server.js")].join("\n"),
    );
    expect(listedProcesses(table, [root(100)], fixtureNow, 5).owned).toEqual([]);
  });

  it("lists nothing under cmd, which launches a tool server on Windows", () => {
    const table = parsePsTable(
      [
        row(7000, 1, "10:00:00", "claude"),
        row(7001, 7000, "10:00:01", "cmd /c npx -y some-server"),
        row(7002, 7001, "10:00:02", "node npx"),
        row(7003, 7002, "10:00:03", "node some-server"),
      ].join("\n"),
    );
    expect(ids(table, [root(7000)], fixtureNow)).toEqual([]);
  });

  it("ignores a root that started after Satellite spawned the session", () => {
    expect(ids(macos, [root(4100, { spawnedAt: rootStart - 10_000 })], fixtureNow)).toEqual([]);
    expect(
      ids(macos, [root(4100, { spawnedAt: rootStart - rootSlackMs + 1 })], fixtureNow),
    ).toEqual([4201, 4402]);
    expect(ids(macos, [root(4100, { spawnedAt: rootStart - 1000 })], fixtureNow)).toEqual([
      4201, 4402,
    ]);
  });

  it("ignores a root that started long before Satellite spawned the session", () => {
    expect(ids(macos, [root(4100, { spawnedAt: rootStart + 86_400_000 })], fixtureNow)).toEqual([]);
    expect(ids(macos, [root(4100, { spawnedAt: rootStart + 2999 })], fixtureNow)).toEqual([
      4201, 4402,
    ]);
  });

  it("names the session and workspace of each process, with two sessions", () => {
    const second = parsePsTable(
      [
        psMacos,
        row(8000, 900, "10:01:00", "claude"),
        row(8001, 8000, "10:02:00", "/bin/sh -c watch"),
        row(8002, 8001, "10:02:01", "tsc --watch"),
      ].join("\n"),
    );
    const listed = listedProcesses(
      second,
      [
        root(4100),
        root(8000, {
          session: "second",
          spawnedAt: Date.UTC(2026, 10, 21, 10, 1, 0),
          workspace: "5b1d1f56-3c2c-4a8f-9d51-7a3b1c2d4e5f",
        }),
      ],
      fixtureNow,
      200,
    ).owned;
    expect(
      listed.map((item) => [item.entry.pid, item.root.session, item.root.workspace.workspace]),
    ).toEqual([
      [8002, "second", "5b1d1f56-3c2c-4a8f-9d51-7a3b1c2d4e5f"],
      [4201, "first", "main"],
      [4402, "first", "main"],
    ]);
  });
});

describe("listedProcesses past the cap", () => {
  it("cuts each workspace on its own and counts what it left out", () => {
    const rows = Array.from({ length: 5 }, (_, index) =>
      row(8100 + index, 8001, `10:03:0${String(index)}`, `worker ${String(index)}`),
    );
    const table = parsePsTable(
      [
        psMacos,
        row(8000, 900, "10:01:00", "claude"),
        row(8001, 8000, "10:02:00", "/bin/sh -c many"),
        ...rows,
      ].join("\n"),
    );
    const other = root(8000, {
      session: "second",
      spawnedAt: Date.UTC(2026, 10, 21, 10, 1, 0),
      workspace: "5b1d1f56-3c2c-4a8f-9d51-7a3b1c2d4e5f",
    });
    const { owned, more } = listedProcesses(table, [root(4100), other], fixtureNow, 3);
    expect(owned.filter((item) => item.root.session === "second")).toHaveLength(3);
    expect(owned.filter((item) => item.root.session === "first")).toHaveLength(2);
    expect(more).toEqual([{ workspace: other.workspace, count: 2 }]);
  });
});

describe("ownedProcess", () => {
  it("owns a listed process and its child, and refuses a young one", () => {
    const roots = [root(4100)];
    expect(ownedProcess(macos, roots, 4301, startOf(4301), fixtureNow)).toBeUndefined();
    for (const pid of [4201, 4203]) {
      const owned = ownedProcess(macos, roots, pid, startOf(pid), fixtureNow);
      expect(owned?.entry.pid).toBe(pid);
      expect(owned?.root.session).toBe("first");
    }
    expect(
      ownedProcess(macos, roots, 4201, startOf(4201), fixtureNow)?.subtree.map(
        (entry) => entry.pid,
      ),
    ).toEqual([4201, 4202, 4203]);
  });

  it("refuses the root, a helper, the agent's shell, a detached process and a stranger", () => {
    const roots = [root(4100)];
    for (const pid of [4100, 4110, 4111, 4200, 4300, 5000, 900, 5001, 1, 4401]) {
      expect(ownedProcess(macos, roots, pid, startOf(pid), fixtureNow)).toBeUndefined();
    }
    expect(ownedProcess(macos, roots, 0, 1, fixtureNow)).toBeUndefined();
    expect(ownedProcess(macos, roots, -4201, startOf(4201), fixtureNow)).toBeUndefined();
    expect(ownedProcess(macos, roots, process.pid, Date.now(), fixtureNow)).toBeUndefined();
    expect(ownedProcess(macos, [], 4201, startOf(4201), fixtureNow)).toBeUndefined();
    expect(
      ownedProcess(macos, [root(4100, { spawnedAt: 0 })], 4201, startOf(4201), fixtureNow),
    ).toBeUndefined();
  });

  it("refuses a right id with another start time", () => {
    expect(
      ownedProcess(macos, [root(4100)], 4201, startOf(4201) + 5000, fixtureNow),
    ).toBeUndefined();
    expect(ownedProcess(macos, [root(4100)], 4201, startOf(4201), fixtureNow)).toBeDefined();
  });

  it("refuses an id owned by another session's root", () => {
    expect(ownedProcess(macos, [root(8000)], 4201, startOf(4201), fixtureNow)).toBeUndefined();
  });
});
