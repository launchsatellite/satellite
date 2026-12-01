import { execFile } from "node:child_process";
import { mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPageOwners } from "../bridge/page-owners.ts";
import type { GitStop } from "../workspaces/git-command.ts";
import { createChanges } from "./changes-handlers.ts";

type Step = (signal?: AbortSignal) => Promise<GitStop | undefined>;
const before = vi.hoisted(() => new Map<string, Step>());

vi.mock("../workspaces/git-command.ts", async (original) => {
  const actual = await original<typeof import("../workspaces/git-command.ts")>();
  return {
    ...actual,
    readGit: async (...call: Parameters<typeof actual.readGit>) =>
      (await before.get(call[1][0] ?? "")?.(call[3])) ?? actual.readGit(...call),
  };
});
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
const workspace = { projectId: "0b9d6c1e-2f3a-4b5c-8d7e-9f0a1b2c3d4e", workspace: "main" };

async function cleanTopic() {
  const base = await realpath(await mkdtemp(join(tmpdir(), "satellite-settled-")));
  const repo = join(base, "repo");
  const home = join(base, "home");
  const config = join(base, "gitconfig");
  await mkdir(home);
  await writeFile(config, "[user]\n\tname = Satellite Test\n\temail = test@example.invalid\n");
  const kept = Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith("GIT_"));
  const env = { ...Object.fromEntries(kept), GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: "1" };
  await run("git", ["init", "-q", "-b", "main", repo], { env });
  const git = async (...args: string[]) =>
    (await run("git", ["-C", repo, ...args], { env })).stdout.trim();
  const write = (text: string) => writeFile(join(repo, "a.txt"), text);
  const commit = async (text: string) => {
    await write(text);
    await git("add", ".");
    await git("commit", "-q", "-m", text);
    return git("rev-parse", "HEAD");
  };
  await git("remote", "add", "origin", join(base, "nowhere"));
  await commit("one");
  await git("update-ref", "refs/remotes/origin/main", "HEAD");
  await git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
  await git("switch", "-q", "-c", "topic");
  const head = await commit("two");
  await git("config", "branch.topic.remote", "origin");
  await git("config", "branch.topic.merge", "refs/heads/main");
  const project = { id: workspace.projectId, path: repo, workspaces: [] };
  const { handlers } = createChanges({
    home,
    store: {
      list: () => Promise.resolve([project]),
      project: () => Promise.resolve(project),
      available: () => Promise.resolve(true),
      addWorkspace: () => Promise.resolve(),
      writable: () => Promise.resolve(true),
      removeWorkspace: () => Promise.resolve(),
      busy: new Set(),
      creating: new Set(),
      removing: new Set(),
    },
  });
  const owner = createPageOwners<object>(() => undefined).ownerFor({});
  const settled = async () => {
    const list = await handlers["changes.list"]({ workspace, view: "branch" }, owner);
    expect(list.changes.kind).toBe("files");
    return list.settledHead;
  };
  return { git, write, commit, head, settled };
}

describe("the settled head of a Branch list", { timeout: 60_000 }, () => {
  afterEach(() => {
    before.clear();
  });

  it("is the commit checked out, whatever its upstream, and never one with an edit on top", async () => {
    const { write, commit, head, settled } = await cleanTopic();
    expect(await settled()).toBe(head);
    await write("three");
    expect(await settled()).toBeNull();
    const next = await commit("three");
    expect(await settled()).toBe(next);
  });

  it("is unknown when a commit or a switch lands during the read", async () => {
    const { git, commit, head, settled } = await cleanTopic();
    expect(await settled()).toBe(head);
    for (const read of ["diff", "status", "rev-parse"]) {
      before.set(read === "diff" ? "-c" : read, async () => {
        before.clear();
        await commit(read);
        return undefined;
      });
      expect(await settled(), read).toBeNull();
      expect(await settled(), read).not.toBeNull();
    }
    before.set("rev-parse", async () => {
      before.clear();
      await git("switch", "-q", "-c", "other");
      return undefined;
    });
    expect(await settled()).toBeNull();
  });

  it("is unknown when the files were read with an edit undone before the last status", async () => {
    const { write, head, settled } = await cleanTopic();
    await write("one");
    before.set("-c", () => {
      before.delete("-c");
      before.set("status", async () => {
        before.clear();
        await write("two");
        return undefined;
      });
      return Promise.resolve(undefined);
    });
    expect(await settled()).toBeNull();
    expect(await settled()).toBe(head);
  });

  it("is unknown when an edit lands after the first status and stays", async () => {
    const { write, settled } = await cleanTopic();
    before.set("-c", async () => {
      before.clear();
      await write("one");
      return undefined;
    });
    expect(await settled()).toBeNull();
  });

  it("sees a change that is only staged, a submodule too", async () => {
    const { git, write, head, settled } = await cleanTopic();
    await write("staged");
    await git("add", ".");
    await write("two");
    expect(await settled()).toBeNull();
    await git("add", ".");
    expect(await settled()).toBe(head);
    await git("update-index", "--add", "--cacheinfo", `160000,${head},lib`);
    expect(await settled()).toBeNull();
  });

  it("is unknown after a failed or slow status, and the list still answers", async () => {
    const { head, settled } = await cleanTopic();
    before.set("status", () => Promise.resolve("failed"));
    expect(await settled()).toBeNull();
    before.set(
      "status",
      (signal) =>
        new Promise((resolve) => {
          signal?.addEventListener("abort", () => {
            resolve("stopped");
          });
        }),
    );
    expect(await settled()).toBeNull();
    before.clear();
    expect(await settled()).toBe(head);
  });
});
