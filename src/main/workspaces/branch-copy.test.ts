import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPageOwners } from "../bridge/page-owners.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import { copyText } from "../platform/clipboard.ts";
import type { ProjectStore } from "../projects/project-list.ts";
import { isCopyable, isShellSafe } from "./branch-copy.ts";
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

function copier(inFront = () => true) {
  const id = randomUUID();
  const held = new Map<string, Promise<undefined>>();
  const store: ProjectStore = {
    busy: new Set(),
    creating: new Set(),
    removing: new Set(),
    available: () => Promise.resolve(true),
    list: () => Promise.resolve([]),
    project: async (projectId) => {
      if (projectId !== id && !held.has(projectId)) {
        throw new BridgeFailure("not-found", "That project is not in Satellite.");
      }
      await held.get(projectId);
      return { id: projectId, path: repo, workspaces: [] };
    },
    addWorkspace: () => Promise.resolve(),
    removeWorkspace: () => Promise.resolve(),
    writable: () => Promise.resolve(true),
  };
  const sessions = {
    countInside: () => 0,
    lostInside: () => Promise.resolve(false),
    stopInside: () => Promise.resolve(true),
  };
  const { handlers } = workspaceHandlers({
    home: join(repo, "home"),
    store,
    sessions,
    inFront,
  });
  const owners = createPageOwners<object>(() => undefined);
  const page = {};
  const copy = (projectId = id) =>
    handlers["workspaces.copy-branch"](
      { workspace: { projectId, workspace: "main" } },
      owners.ownerFor(page),
    );
  const slow = () => {
    const projectId = randomUUID();
    const gate = Promise.withResolvers<undefined>();
    held.set(projectId, gate.promise);
    return {
      copying: copy(projectId),
      release: () => {
        gate.resolve(undefined);
      },
    };
  };
  return {
    copy,
    slow,
    reload: () => {
      owners.end(page);
    },
  };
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
    const { copy } = copier();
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
    await expect(copier().copy(randomUUID())).rejects.toMatchObject({ code: "not-found" });
    expect(copyText).not.toHaveBeenCalled();
    vi.mocked(copyText).mockRejectedValueOnce(new Error("no clipboard"));
    vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
    await expect(copier().copy()).rejects.toMatchObject({ code: "failed" });
  });
});

describe("a copy that comes late", { timeout: 30_000 }, () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["performance"] });
  });

  it("never replaces a newer one", async () => {
    const { copy, slow } = copier();
    const first = slow();
    vi.advanceTimersByTime(1000);
    await copy();
    first.release();
    await expect(first.copying).rejects.toMatchObject({ code: "refused" });
    expect(copyText).toHaveBeenCalledTimes(1);
  });

  it("writes nothing after 2 seconds, or less than a second after another write", async () => {
    const { copy, slow } = copier();
    const late = slow();
    vi.advanceTimersByTime(2001);
    late.release();
    await expect(late.copying).rejects.toMatchObject({ code: "failed" });
    const near = slow();
    vi.advanceTimersByTime(900);
    near.release();
    await near.copying;
    vi.advanceTimersByTime(100);
    await expect(copy()).rejects.toMatchObject({ code: "limit" });
    expect(copyText).toHaveBeenCalledTimes(1);
  });

  it("waits for a write to end and then a second more, however long it takes", async () => {
    const { copy, slow } = copier();
    const written = Promise.withResolvers<undefined>();
    const begun = Promise.withResolvers<undefined>();
    vi.mocked(copyText).mockImplementationOnce(() => {
      begun.resolve(undefined);
      return written.promise;
    });
    const first = slow();
    first.release();
    await begun.promise;
    vi.advanceTimersByTime(5000);
    await expect(slow().copying).rejects.toMatchObject({ code: "limit" });
    written.resolve(undefined);
    await first.copying;
    vi.advanceTimersByTime(999);
    await expect(copy()).rejects.toMatchObject({ code: "limit" });
    vi.advanceTimersByTime(1000);
    await copy();
    expect(copyText).toHaveBeenCalledTimes(2);
  });

  it("writes nothing once its page is gone or the window is behind", async () => {
    let front = true;
    const { copy, slow, reload } = copier(() => front);
    const gone = slow();
    reload();
    gone.release();
    await expect(gone.copying).rejects.toThrow();
    vi.advanceTimersByTime(1000);
    const behind = slow();
    front = false;
    behind.release();
    await expect(behind.copying).rejects.toMatchObject({ code: "refused" });
    vi.advanceTimersByTime(1000);
    await expect(copy()).rejects.toMatchObject({ code: "refused" });
    expect(copyText).not.toHaveBeenCalled();
  });
});

describe("isShellSafe", () => {
  it("refuses what a shell acts on in a name with no quotes, and keeps ordinary names", () => {
    const acted = Array.from("$`;|&<>()'\"!{}%,=\u00a0\u3000\u2018\u201d");
    for (const character of acted) expect(isShellSafe(`fix${character}x`)).toBe(false);
    for (const name of ["#x", "@x", "\u2013x", "\u2014x"]) expect(isShellSafe(name)).toBe(false);
    for (const name of [
      "feature/x",
      "fix/#123",
      "dependabot/npm_and_yarn/@types/node-20",
      "größe",
      "機能/ログイン",
      "v1.2+build",
    ]) {
      expect(isShellSafe(name)).toBe(true);
    }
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
