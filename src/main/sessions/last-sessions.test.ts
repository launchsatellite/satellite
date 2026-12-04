import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rmdir,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { steadyMs, type Hold } from "../platform/session-process.ts";
import { createLastSessions } from "./last-sessions.ts";

const projectId = "0b9d6c1e-2f3a-4b5c-8d7e-9f0a1b2c3d4e";
const workspace = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const first = "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a";
const second = "3e4f5a6b-7c8d-4e9f-8a1b-2c3d4e5f6a7b";
const hold: Hold = {
  launch: "4f5a6b7c-8d9e-4f0a-9b2c-3d4e5f6a7b8c",
  sessionId: first,
  folder: "/work",
  pid: process.pid,
  host: 4000,
  before: 1,
  after: 2,
  lost: 3,
  timer: 0,
};
const main = { projectId, workspace: "main" } as const;
const other = { projectId, workspace } as const;

describe("createLastSessions", () => {
  it("keeps every change made at once, in order", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "satellite-last-")));
    const last = createLastSessions(home);
    await Promise.all([
      last.set(main, first),
      last.set(other, second),
      last.forget(main, first),
      last.set(main, second),
    ]);
    await last.flush();
    expect(await last.get(main)).toBe(second);
    expect(await last.get(other)).toBe(second);
    const reloaded = createLastSessions(home);
    expect(await reloaded.get(main)).toBe(second);
    expect(await reloaded.get(other)).toBe(second);
  });

  it("leaves a file a newer Satellite saved exactly as it is", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "satellite-last-")));
    const saved = JSON.stringify({ version: 3, last: [] });
    await writeFile(join(home, "sessions.json"), saved);
    const last = createLastSessions(home);
    await last.set(main, first);
    await last.flush();
    expect(await last.get(main)).toBe(first);
    expect(await readFile(join(home, "sessions.json"), "utf8")).toBe(saved);
    expect(await readdir(home)).toEqual(["sessions.json"]);
  });

  it("saves a change still waiting in line when flushed", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "satellite-last-")));
    const last = createLastSessions(home);
    void last.set(main, first);
    void last.set(other, second);
    await last.flush();
    const reloaded = createLastSessions(home);
    expect(await reloaded.get(main)).toBe(first);
    expect(await reloaded.get(other)).toBe(second);
  });

  it("forgets every workspace no longer on record, and keeps it forgotten on disk", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "satellite-last-")));
    const last = createLastSessions(home);
    await last.set(main, first);
    await last.set(other, second);
    await last.keepOnly([main]);
    await last.flush();
    const reloaded = createLastSessions(home);
    expect(await reloaded.get(main)).toBe(first);
    expect(await reloaded.get(other)).toBeUndefined();
  });

  it("keeps a hold through every change of the record and a reopening, until its launch is released", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "satellite-last-")));
    const again = { ...hold, launch: "5a6b7c8d-9e0f-4a1b-8c3d-4e5f6a7b8c9d" };
    await writeFile(
      join(home, "sessions.json"),
      JSON.stringify({ version: 1, last: [{ ...main, sessionId: first }] }),
    );
    const last = createLastSessions(home);
    expect(await last.hold(hold)).toBe(true);
    expect(await last.hold({ ...hold, pid: 1 })).toBe(true);
    expect(await last.hold(again)).toBe(true);
    await last.set(main, second);
    await last.forget(main, second);
    await last.keepOnly([]);
    await last.release(again.launch);
    const reopened = createLastSessions(home);
    expect(await reopened.held(first)).toEqual([hold]);
    expect(await reopened.held(second)).toEqual([]);
  });

  it("lets go on opening of a hold from before a restart, and saves that", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "satellite-last-")));
    const file = join(home, "sessions.json");
    const old = { ...hold, timer: steadyMs() + 60_000 };
    await writeFile(file, JSON.stringify({ version: 2, last: [], holds: [old] }));
    const last = createLastSessions(home);
    expect(await last.held(first)).toEqual([]);
    await last.flush();
    expect(await readFile(file, "utf8")).not.toContain(hold.launch);
    expect(await last.hold(old)).toBe(true);
    expect(await last.held(first)).toEqual([old]);
  });

  it("makes room in a full list only with holds whose process is gone", async () => {
    const gone = new Set<number>();
    const kill = vi.spyOn(process, "kill").mockImplementation((pid) => {
      if (gone.has(pid)) throw Object.assign(new Error("gone"), { code: "ESRCH" });
      return true;
    });
    try {
      const home = await realpath(await mkdtemp(join(tmpdir(), "satellite-last-")));
      const holds = Array.from({ length: 200 }, (_, index) => ({
        ...hold,
        launch: `4f5a6b7c-8d9e-4f0a-9b2c-${index.toString().padStart(12, "0")}`,
        pid: index,
      }));
      await writeFile(join(home, "sessions.json"), JSON.stringify({ version: 2, last: [], holds }));
      const last = createLastSessions(home);
      expect(await last.held(first)).toEqual(holds);
      gone.add(0).add(7);
      expect(await last.hold(hold)).toBe(true);
      expect(await last.held(first)).toEqual([...holds.filter(({ pid }) => pid !== 7), hold]);
    } finally {
      kill.mockRestore();
    }
  });

  it("reports a hold it can't save, with a full list or a file it may not write", async () => {
    const logged = vi.spyOn(console, "error").mockReturnValue(undefined);
    try {
      const home = await realpath(await mkdtemp(join(tmpdir(), "satellite-last-")));
      const file = join(home, "sessions.json");
      const holds = Array.from({ length: 200 }, (_, index) => ({
        ...hold,
        launch: `4f5a6b7c-8d9e-4f0a-9b2c-${index.toString().padStart(12, "0")}`,
      }));
      await writeFile(file, JSON.stringify({ version: 2, last: [], holds }));
      expect(await createLastSessions(home).hold(hold)).toBe(false);
      await writeFile(file, JSON.stringify({ version: 3 }));
      const newer = createLastSessions(home);
      expect(await newer.hold(hold)).toBe(false);
      expect(await newer.held(first)).toEqual([hold]);
      expect(logged).toHaveBeenCalledWith("A conversation's hold could not be saved");
    } finally {
      logged.mockRestore();
    }
  });

  it("ignores a session id that is not a UUID", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "satellite-last-")));
    const last = createLastSessions(home);
    await expect(last.set(main, "--help")).resolves.toBeUndefined();
    expect(await last.get(main)).toBeUndefined();
  });

  it("forgetProject removes every saved session of that project and no other", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "satellite-last-")));
    const last = createLastSessions(home);
    const elsewhere = {
      projectId: "5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d",
      workspace: "main",
    } as const;
    await last.set(main, first);
    await last.set(other, second);
    await last.set(elsewhere, first);
    await last.forgetProject(projectId);
    await last.flush();
    const reloaded = createLastSessions(home);
    expect(await reloaded.get(main)).toBeUndefined();
    expect(await reloaded.get(other)).toBeUndefined();
    expect(await reloaded.get(elsewhere)).toBe(first);
  });

  it("forgetProject fails when sessions.json came from a newer Satellite, with nothing known to forget", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "satellite-last-")));
    const file = join(home, "sessions.json");
    await writeFile(file, JSON.stringify({ version: 3, last: [] }));
    await expect(createLastSessions(home).forgetProject(projectId)).rejects.toThrow();
    await writeFile(file, JSON.stringify({ version: 2, last: [], holds: [] }));
    await createLastSessions(home).forgetProject(projectId);
  });

  it.skipIf(process.platform === "win32")(
    "forgetProject fails when sessions.json can't be read",
    async () => {
      const logged = vi.spyOn(console, "error").mockReturnValue(undefined);
      const home = await realpath(await mkdtemp(join(tmpdir(), "satellite-last-")));
      const file = join(home, "sessions.json");
      await writeFile(file, JSON.stringify({ version: 2, last: [], holds: [] }));
      await chmod(file, 0o000);
      try {
        await expect(createLastSessions(home).forgetProject(projectId)).rejects.toThrow();
      } finally {
        await chmod(file, 0o600);
        logged.mockRestore();
      }
    },
  );

  it("a full list's set that can't save evicts nothing, so forgetProject still clears the oldest on disk", async () => {
    const logged = vi.spyOn(console, "error").mockReturnValue(undefined);
    try {
      const home = await realpath(await mkdtemp(join(tmpdir(), "satellite-last-")));
      const file = join(home, "sessions.json");
      const filler = Array.from({ length: 4199 }, (_, index) => ({
        projectId: `${index.toString(16).padStart(8, "0")}-0000-4000-8000-000000000000`,
        workspace: "main",
        sessionId: second,
      }));
      await writeFile(
        file,
        JSON.stringify({ version: 2, last: [{ ...main, sessionId: first }, ...filler], holds: [] }),
      );
      const last = createLastSessions(home);
      expect(await last.get(main)).toBe(first);
      await rename(file, `${file}.kept`);
      await mkdir(join(file, "inside"), { recursive: true });
      await last.set({ projectId: workspace, workspace: "main" }, second);
      expect(await last.get(main)).toBe(first);
      await rmdir(join(file, "inside"));
      await rmdir(file);
      await rename(`${file}.kept`, file);
      await last.forgetProject(projectId);
      await last.flush();
      expect(await createLastSessions(home).get(main)).toBeUndefined();
    } finally {
      logged.mockRestore();
    }
  });

  it("a forget that can't save keeps the session, so a later forgetProject still clears it on disk", async () => {
    const logged = vi.spyOn(console, "error").mockReturnValue(undefined);
    try {
      const home = await realpath(await mkdtemp(join(tmpdir(), "satellite-last-")));
      const file = join(home, "sessions.json");
      const last = createLastSessions(home);
      await last.set(main, first);
      await last.flush();
      await rename(file, `${file}.kept`);
      await mkdir(join(file, "inside"), { recursive: true });
      await last.forget(main, first);
      expect(await last.get(main)).toBe(first);
      await rmdir(join(file, "inside"));
      await rmdir(file);
      await rename(`${file}.kept`, file);
      await last.forgetProject(projectId);
      await last.flush();
      expect(await createLastSessions(home).get(main)).toBeUndefined();
    } finally {
      logged.mockRestore();
    }
  });

  it("forgetProject fails when it can't save, and keeps the sessions so a retry forgets them", async () => {
    const logged = vi.spyOn(console, "error").mockReturnValue(undefined);
    try {
      const home = await realpath(await mkdtemp(join(tmpdir(), "satellite-last-")));
      const file = join(home, "sessions.json");
      const last = createLastSessions(home);
      await last.set(main, first);
      await last.flush();
      await rename(file, `${file}.kept`);
      await mkdir(join(file, "inside"), { recursive: true });
      await expect(last.forgetProject(projectId)).rejects.toThrow();
      expect(await last.get(main)).toBe(first);
      await rmdir(join(file, "inside"));
      await rmdir(file);
      await rename(`${file}.kept`, file);
      await last.forgetProject(projectId);
      await last.flush();
      expect(await createLastSessions(home).get(main)).toBeUndefined();
    } finally {
      logged.mockRestore();
    }
  });
});
