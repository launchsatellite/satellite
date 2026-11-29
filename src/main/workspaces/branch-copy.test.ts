import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPageOwners } from "../bridge/page-owners.ts";
import { BridgeFailure } from "../bridge/registry.ts";
import { copyText } from "../platform/clipboard.ts";
import type { ProjectStore } from "../projects/project-list.ts";
import { isCopyable } from "./branch-copy.ts";
import { workspaceHandlers } from "./workspace-handlers.ts";

vi.mock("../platform/clipboard.ts", () => ({ copyText: vi.fn() }));
vi.mock("../platform/user-environment.ts", () => ({
  userEnvironment: () =>
    Promise.resolve(
      Object.fromEntries(
        Object.entries(process.env).filter(
          (entry): entry is [string, string] => entry[1] !== undefined,
        ),
      ),
    ),
}));

const run = promisify(execFile);
let repo = "";

async function git(...args: string[]): Promise<void> {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith("GIT_")),
  );
  await run("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@x.invalid", ...args], {
    env,
  });
}

function copier() {
  const id = randomUUID();
  const store: ProjectStore = {
    busy: new Set(),
    creating: new Set(),
    available: () => Promise.resolve(true),
    list: () => Promise.resolve([]),
    project: (projectId) =>
      projectId === id
        ? Promise.resolve({ id, path: repo, workspaces: [] })
        : Promise.reject(new BridgeFailure("not-found", "That repo is not in Satellite.")),
    addWorkspace: () => Promise.resolve(),
    removeWorkspace: () => Promise.resolve(),
    writable: () => Promise.resolve(true),
  };
  const sessions = { countInside: () => 0, stopInside: () => Promise.resolve() };
  const { handlers } = workspaceHandlers({ home: join(repo, "home"), store, sessions });
  const owner = createPageOwners<object>(() => undefined).ownerFor({});
  return (projectId = id) =>
    handlers["workspaces.copy-branch"]({ workspace: { projectId, workspace: "main" } }, owner);
}

beforeEach(async () => {
  repo = await realpath(await mkdtemp(join(tmpdir(), "satellite-copy-")));
  await git("init", "-q", "-b", "feat/größe");
  await git("commit", "-q", "--allow-empty", "-m", "first");
});

afterEach(() => {
  vi.useRealTimers();
  vi.mocked(copyText).mockReset();
});

describe("workspaces.copy-branch", { timeout: 30_000 }, () => {
  it("copies the branch checked out now, once a second, and nothing on a detached head", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const copy = copier();
    await copy();
    await git("switch", "-q", "-c", "renamed");
    await expect(copy()).rejects.toMatchObject({ code: "limit" });
    vi.advanceTimersByTime(1000);
    await copy();
    await git("switch", "-q", "--detach");
    vi.advanceTimersByTime(1000);
    await expect(copy()).rejects.toMatchObject({ code: "refused" });
    expect(vi.mocked(copyText).mock.calls).toEqual([["feat/größe"], ["renamed"]]);
  });

  it("copies nothing for a repo that is not in Satellite and says when the copy fails", async () => {
    await expect(copier()(randomUUID())).rejects.toMatchObject({ code: "not-found" });
    expect(copyText).not.toHaveBeenCalled();
    vi.mocked(copyText).mockRejectedValueOnce(new Error("no clipboard"));
    vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
    await expect(copier()()).rejects.toMatchObject({ code: "failed" });
  });
});

describe("isCopyable", () => {
  it("refuses a name that would paste as anything but what it shows", () => {
    const hidden = ["\n", "\r", "\0", "\u0085", "\u2028", "\u202e", "\u2066", "\u200b", "\ufeff"];
    for (const character of hidden) expect(isCopyable(`fix${character}login`)).toBe(false);
    for (const name of ["", "-x", "a..b", "a b", "a\ufffdb", "a\ud800", "x".repeat(256)]) {
      expect(isCopyable(name)).toBe(false);
    }
    for (const name of ["main", "feat/login", "größe", "x".repeat(255)]) {
      expect(isCopyable(name)).toBe(true);
    }
  });
});
