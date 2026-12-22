import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, it, vi } from "vitest";
import { processesLimits, processRow } from "../../shared/bridge-contract.ts";
import type { BridgeOwner } from "../bridge/registry.ts";
import { parseLsof } from "../platform/listening-ports.ts";
import {
  fixtureNow,
  lsofMacos,
  psMacos,
  runsOutsideTheFixtures,
} from "../platform/process.test-fixture.ts";
import { type ProcessEntry, parsePsTable, readProcessTable } from "../platform/process-table.ts";
import type { SessionRoot } from "./listed-processes.ts";
import { StopNotConfirmed, StopRefused } from "../platform/process-tree.ts";
import { createProcesses, type RunningRoot } from "./processes-handlers.ts";

const ownPid = process.pid;
runsOutsideTheFixtures();

const project = "6f1c2a7e-3b4d-4c5e-9f60-718293a4b5c6";
const sessionOne = "0b8f6a52-5f0e-4f3a-8c5e-1d2b3c4d5e6f";
const sessionTwo = "1c9a7b63-6a1f-4b4b-9d6f-2e3c4d5e6f70";
const rootStart = Date.UTC(2026, 10, 21, 10, 0, 0);

function fakeOwner(id: number): BridgeOwner {
  return { id, emit: () => undefined, onGone: () => undefined };
}

const pageOne = fakeOwner(1);
const pageTwo = fakeOwner(2);

function root(session: string, pid: number, spawnedAt = rootStart): SessionRoot {
  return {
    session,
    workspace: { projectId: project, workspace: "main" },
    pid,
    spawnedAt,
    shell: false,
  };
}

function setup(
  options: {
    table?: ProcessEntry[];
    roots?: RunningRoot[];
    end?: (target: ProcessEntry) => Promise<void>;
    home?: string;
  } = {},
) {
  let clock = fixtureNow;
  const table = options.table ?? parsePsTable(psMacos);
  const readTable = vi.fn(() => Promise.resolve(table));
  const readPorts = vi.fn(() => Promise.resolve(parseLsof(lsofMacos)));
  const readCommandLines = vi.fn((entries: readonly Pick<ProcessEntry, "pid" | "started">[]) =>
    Promise.resolve(
      new Map(
        table
          .filter((entry) => entries.some(({ pid }) => pid === entry.pid))
          .map((entry) => [entry.pid, entry.command]),
      ),
    ),
  );
  const end = vi.fn(options.end ?? (() => Promise.resolve()));
  const processes = createProcesses({
    roots: () => options.roots ?? [{ owner: pageOne, root: root(sessionOne, 4100) }],
    readTable,
    readPorts,
    readCommandLines,
    end,
    now: () => clock,
    home: options.home ?? "/srv/nobody",
  });
  return {
    list: (owner: BridgeOwner = pageOne) => processes.handlers["processes.list"]({}, owner),
    stop: (pid: number, started: number, owner: BridgeOwner = pageOne) =>
      processes.handlers["processes.stop"]({ pid, started }, owner),
    count: () => processes.count(),
    countOf: (session: string) => processes.countOf(session),
    readTable,
    readPorts,
    readCommandLines,
    end,
    table,
    tick: (ms: number) => {
      clock += ms;
    },
  };
}

function startOf(table: readonly ProcessEntry[], pid: number): number {
  const started = table.find((entry) => entry.pid === pid)?.started;
  if (started === undefined || started === null) throw new Error("no start");
  return started;
}

describe("processes.list", () => {
  it("shows the short name when the full command cannot be read", async () => {
    const { list, readCommandLines } = setup({
      table: parsePsTable(psMacos).map((entry) =>
        entry.pid === 4402 ? { ...entry, command: "node" } : entry,
      ),
    });
    readCommandLines.mockResolvedValueOnce(new Map());
    const answer = await list();
    expect(answer.rows.find((row) => row.pid === 4402)?.command).toBe("node");
  });

  it("asks for the full command of the listed ids only", async () => {
    const { list, readCommandLines } = setup();
    const answer = await list();
    expect(readCommandLines).toHaveBeenCalledTimes(1);
    expect(readCommandLines.mock.calls[0]?.[0].map(({ pid }) => pid)).toEqual(
      answer.rows.map((row) => row.pid),
    );
  });

  it("answers failed, never an empty list, when sessions run and the table reads empty", async () => {
    const { list, readTable } = setup();
    readTable.mockResolvedValueOnce([]);
    await expect(list()).rejects.toMatchObject({ code: "failed" });
  });

  it("counts every listed process for the quit question, and fails when the table reads empty", async () => {
    const { count, list, readTable } = setup();
    const { rows, more } = await list();
    expect(rows.length).toBeGreaterThan(0);
    expect(await count()).toBe(rows.length + more.reduce((total, left) => total + left.count, 0));
    const empty = setup();
    empty.readTable.mockResolvedValueOnce([]);
    await expect(empty.count()).rejects.toMatchObject({ code: "failed" });
    expect(readTable).toHaveBeenCalledTimes(1);
  });

  it("counts one session's own processes for its close, and answers a doubt for one it can't find", async () => {
    const roots = [
      { owner: pageOne, root: root(sessionOne, 4100) },
      { owner: pageOne, root: root(sessionTwo, 999_999) },
    ];
    const { countOf, list } = setup({ roots });
    const { rows } = await list();
    expect(rows.length).toBeGreaterThan(0);
    expect(await countOf(sessionOne)).toBe(rows.length);
    expect(await countOf(sessionTwo)).toBe(0);
    expect(await countOf(project)).toBeNull();
  });

  it("answers a doubt for a close once the workspace holds more than its rows", async () => {
    const table = parsePsTable(psMacos);
    const shell = table.find(({ pid }) => pid === 4200);
    if (shell === undefined) throw new Error("the fixture lost its shell");
    const servers = Array.from({ length: processesLimits.rows + 1 }, (_, index) => ({
      ...shell,
      pid: 50_000 + index,
      parent: shell.pid,
      name: "node",
    }));
    const { countOf } = setup({ table: [...table, ...servers] });
    expect(await countOf(sessionOne)).toBeNull();
  });

  it("shows the home folder as a tilde before anything crosses", async () => {
    const table = parsePsTable(psMacos).map((entry) =>
      entry.pid === 4402 ? { ...entry, command: "node /srv/owner/app/worker.js" } : entry,
    );
    const { list } = setup({ table, home: "/srv/owner" });
    const answer = await list();
    expect(answer.rows.find((row) => row.pid === 4402)?.command).toBe("node ~/app/worker.js");
  });

  it("lists rows with a hidden, cut command and the ports of the whole subtree", async () => {
    const table = parsePsTable(psMacos).map((entry) =>
      entry.pid === 4402
        ? { ...entry, command: `node worker.js --token ${"t".repeat(40)} ${"word ".repeat(80)}` }
        : entry,
    );
    const { list } = setup({ table });
    const answer = await list();
    expect(answer.at).toBe(fixtureNow);
    expect(answer.more).toEqual([]);
    expect(answer.rows.map((row) => row.pid)).toEqual([4201, 4402]);
    expect(answer.rows[0]).toMatchObject({
      command: "npm run dev",
      cut: false,
      session: sessionOne,
      ports: [
        { port: 5173, url: "http://[::1]:5173/" },
        { port: 9229, url: "http://127.0.0.1:9229/" },
        { port: 9230, url: "http://[::1]:9230/" },
      ],
    });
    expect(answer.rows[1]?.command.startsWith("node worker.js --token ***")).toBe(true);
    expect(answer.rows[1]?.cut).toBe(true);
    for (const row of answer.rows) expect(processRow.safeParse(row).success).toBe(true);
  });

  it("shows a port bound elsewhere with no address", async () => {
    const { list } = setup();
    const answer = await list();
    expect(answer.rows[1]?.ports).toEqual([
      { port: 8080, url: null },
      { port: 8081, url: "http://127.0.0.1:8081/" },
    ]);
    const row = answer.rows[0];
    expect(
      processRow.safeParse({ ...row, ports: [{ port: 80, url: "http://example.com:80/" }] })
        .success,
    ).toBe(false);
  });

  it("reads no table while no session runs", async () => {
    const { list, stop, readTable } = setup({ roots: [] });
    expect(await list()).toEqual({ at: fixtureNow, rows: [], more: [] });
    await expect(stop(4201, startOf(parsePsTable(psMacos), 4201))).rejects.toMatchObject({
      code: "not-found",
    });
    expect(readTable).not.toHaveBeenCalled();
  });

  it("reads no ports when nothing is listed", async () => {
    const { list, readPorts } = setup({ roots: [] });
    expect(await list()).toEqual({ at: fixtureNow, rows: [], more: [] });
    expect(readPorts).not.toHaveBeenCalled();
  });

  it("reads the table once for callers that overlap and again after 2 seconds", async () => {
    const { list, readTable, tick } = setup();
    await Promise.all([list(), list(), list()]);
    expect(readTable).toHaveBeenCalledTimes(1);
    tick(1999);
    await list();
    expect(readTable).toHaveBeenCalledTimes(1);
    tick(1);
    await list();
    expect(readTable).toHaveBeenCalledTimes(2);
  });

  it("lists only the asking page's sessions", async () => {
    const second = parsePsTable(
      [
        psMacos,
        "8000 900 8000 S Sat Nov 21 10:01:00 2026 claude",
        "8001 8000 8001 S Sat Nov 21 10:02:00 2026 /bin/sh -c watch",
        "8002 8001 8001 S Sat Nov 21 10:02:01 2026 tsc --watch",
      ].join("\n"),
    );
    const roots = [
      { owner: pageOne, root: root(sessionOne, 4100) },
      { owner: pageTwo, root: root(sessionTwo, 8000, Date.UTC(2026, 10, 21, 10, 1, 0)) },
    ];
    const { list } = setup({ table: second, roots });
    expect((await list(pageOne)).rows.map((row) => row.pid)).toEqual([4201, 4402]);
    expect((await list(pageTwo)).rows.map((row) => row.pid)).toEqual([8002]);
    expect((await list(fakeOwner(3))).rows).toEqual([]);
  });
});

describe("processes.stop", () => {
  it("stops a listed process from a fresh table and never the cached one", async () => {
    const { list, stop, end, readTable, table } = setup();
    await list();
    readTable.mockResolvedValueOnce(parsePsTable(psMacos));
    await stop(4201, startOf(table, 4201));
    expect(end).toHaveBeenCalledTimes(1);
    expect(end.mock.calls[0]?.[0].pid).toBe(4201);
    await list();
    expect(readTable).toHaveBeenCalledTimes(3);
  });

  it("refuses an id that left the table, an id whose start changed and a process no session started, and ends nothing", async () => {
    const { stop, end, table } = setup();
    await expect(stop(9999, 1_000_000)).rejects.toMatchObject({ code: "not-found" });
    await expect(stop(4201, startOf(table, 4201) + 5000)).rejects.toMatchObject({
      code: "not-found",
    });
    await expect(stop(5000, startOf(table, 5000))).rejects.toMatchObject({ code: "not-found" });
    await expect(stop(4100, startOf(table, 4100))).rejects.toMatchObject({ code: "not-found" });
    await expect(stop(4200, startOf(table, 4200))).rejects.toMatchObject({ code: "not-found" });
    await expect(stop(4301, startOf(table, 4301))).rejects.toMatchObject({ code: "not-found" });
    await expect(stop(4201, startOf(table, 4201), pageTwo)).rejects.toMatchObject({
      code: "not-found",
    });
    expect(end).not.toHaveBeenCalled();
  });

  it("reads the table once for a flood of refused stops and leaves a list's reuse alone", async () => {
    const { list, stop, readTable, tick } = setup();
    await list();
    expect(readTable).toHaveBeenCalledTimes(1);
    for (let attempt = 0; attempt < 50; attempt += 1) {
      await expect(stop(9999 + attempt, 1_000_000)).rejects.toMatchObject({ code: "not-found" });
      await list();
    }
    expect(readTable).toHaveBeenCalledTimes(2);
    tick(1500);
    await expect(stop(9999, 1_000_000)).rejects.toMatchObject({ code: "not-found" });
    expect(readTable).toHaveBeenCalledTimes(3);
  });

  it("does not answer not-found from a table that failed to read a moment ago", async () => {
    const { stop, readTable, table, end, tick } = setup();
    readTable.mockResolvedValueOnce([]);
    await expect(stop(4402, startOf(table, 4402))).rejects.toMatchObject({ code: "failed" });
    tick(400);
    await stop(4402, startOf(table, 4402));
    expect(end).toHaveBeenCalledTimes(1);
  });

  it("answers failed with its sentence when the stop could not be confirmed", async () => {
    const { stop, table } = setup({
      end: () => Promise.reject(new StopNotConfirmed("still running")),
    });
    await expect(stop(4402, startOf(table, 4402))).rejects.toMatchObject({
      code: "failed",
      message: "Satellite couldn't confirm that the process stopped. Check the list.",
    });
  });

  it("shows the short name when the second read gives an empty command", async () => {
    const { list, readCommandLines } = setup({
      table: parsePsTable(psMacos).map((entry) =>
        entry.pid === 4402 ? { ...entry, command: "node" } : entry,
      ),
    });
    readCommandLines.mockResolvedValueOnce(new Map([[4402, ""]]));
    expect((await list()).rows.find((row) => row.pid === 4402)?.command).toBe("node");
  });

  it("refuses a second stop while one runs", async () => {
    const release = Promise.withResolvers<undefined>();
    const { stop, end, table } = setup({ end: () => release.promise });
    const first = stop(4201, startOf(table, 4201));
    await expect(stop(4402, startOf(table, 4402))).rejects.toMatchObject({ code: "limit" });
    release.resolve(undefined);
    await first;
    await stop(4402, startOf(table, 4402));
    expect(end).toHaveBeenCalledTimes(2);
  });

  it("stops nothing when the table cannot be read", async () => {
    const { stop, end, readTable, table } = setup();
    readTable.mockResolvedValueOnce([]);
    await expect(stop(4201, startOf(table, 4201))).rejects.toMatchObject({ code: "failed" });
    expect(end).not.toHaveBeenCalled();
  });

  it("answers failed, not success, when ending reports an unreadable table", async () => {
    const { stop, table } = setup({ end: () => Promise.reject(new StopRefused("no table")) });
    await expect(stop(4201, startOf(table, 4201))).rejects.toMatchObject({ code: "failed" });
  });
});

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function findChildOf(parent: number): Promise<ProcessEntry> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const found = (await readProcessTable()).find((entry) => entry.parent === parent);
    if (found !== undefined) return found;
    await delay(100);
  }
  throw new Error("the started process never showed in the table");
}

async function startOfPid(pid: number): Promise<number> {
  const started = (await readProcessTable()).find((entry) => entry.pid === pid)?.started;
  if (started === undefined || started === null) throw new Error("no start");
  return started;
}

describe.skipIf(process.platform === "win32")("with real processes", () => {
  it("stops what a session's shell started and refuses everything else", async () => {
    const idle = "setInterval(() => {}, 1000)";
    const shellCommand = '"$0" -e "$1"; exit $?';
    const rootScript = `const { spawn } = require('node:child_process'); const shell = spawn('/bin/sh', ['-c', ${JSON.stringify(shellCommand)}, process.execPath, ${JSON.stringify(idle)}], { stdio: 'ignore' }); console.log(shell.pid); ${idle};`;
    const sessionProgram = spawn(process.execPath, ["-e", rootScript], {
      stdio: ["ignore", "pipe", "ignore"],
    });
    const stranger = spawn(process.execPath, ["-e", idle], { stdio: "ignore" });
    const spawnedAt = Date.now();
    const programPid = sessionProgram.pid ?? 0;
    const strangerPid = stranger.pid ?? 0;
    let shellPid = 0;
    let serverPid = 0;
    try {
      shellPid = (await findChildOf(programPid)).pid;
      const server = await findChildOf(shellPid);
      serverPid = server.pid;
      const { handlers } = createProcesses({
        roots: () => [{ owner: pageOne, root: root(sessionOne, programPid, spawnedAt) }],
        now: () => Date.now() + 11_000,
      });
      const stop = (pid: number, started: number, owner = pageOne) =>
        handlers["processes.stop"]({ pid, started }, owner);
      const everyoneAlive = () =>
        [programPid, shellPid, serverPid, strangerPid].every((pid) => isAlive(pid));
      const refusals: [number, number, BridgeOwner, string][] = [
        [programPid, await startOfPid(programPid), pageOne, "not-found"],
        [shellPid, await startOfPid(shellPid), pageOne, "not-found"],
        [strangerPid, await startOfPid(strangerPid), pageOne, "not-found"],
        [ownPid, await startOfPid(ownPid), pageOne, "not-found"],
        [serverPid, await startOfPid(serverPid), pageTwo, "not-found"],
        [serverPid, (server.started ?? 0) + 5000, pageOne, "not-found"],
        [serverPid + 100_000, server.started ?? 0, pageOne, "not-found"],
      ];
      for (const [pid, started, owner, code] of refusals) {
        await expect(stop(pid, started, owner)).rejects.toMatchObject({ code });
        expect(everyoneAlive()).toBe(true);
      }
      await stop(serverPid, server.started ?? 0);
      for (let attempt = 0; attempt < 30 && isAlive(serverPid); attempt += 1) await delay(100);
      expect(isAlive(serverPid)).toBe(false);
      expect([programPid, strangerPid].every((pid) => isAlive(pid))).toBe(true);
    } finally {
      for (const pid of [serverPid, shellPid, programPid, strangerPid]) {
        if (pid > 1 && isAlive(pid)) process.kill(pid, "SIGKILL");
      }
    }
  }, 30_000);
});
