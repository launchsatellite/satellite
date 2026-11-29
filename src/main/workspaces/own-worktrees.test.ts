import { execFile } from "node:child_process";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it, vi } from "vitest";
import { readChangeList } from "../changes/change-list.ts";
import { changedCount, readStatus } from "./changed-files.ts";
import { namesLink, ownWorktreeEntries, recordName, spelledPath } from "./own-worktrees.ts";
import { gitReadMs } from "./git-command.ts";
import { markStuck, rootsWithStuckReads } from "../changes/file-sides.ts";
import { listWorktrees } from "./worktree-list.ts";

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

const files = vi.hoisted(() => {
  const calls: {
    touched: string[];
    held?: ((path: string) => Promise<void> | undefined) | undefined;
  } = { touched: [] };
  return calls;
});

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  const seen =
    <Args extends [unknown, ...unknown[]], Result>(call: (...args: Args) => Promise<Result>) =>
    async (...args: Args) => {
      const path = String(args[0]);
      files.touched.push(path);
      await files.held?.(path);
      return call(...args);
    };
  return {
    ...actual,
    lstat: seen(actual.lstat),
    open: seen(actual.open),
    readlink: seen(actual.readlink),
    realpath: seen(actual.realpath),
    stat: seen(actual.stat),
  };
});

const git = vi.hoisted(() => {
  const calls: { held?: ((signal?: AbortSignal) => Promise<undefined>) | undefined } = {};
  return calls;
});

vi.mock("./worktree-list.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./worktree-list.ts")>();
  return {
    ...actual,
    commonFolderPath: (folder: string, signal?: AbortSignal) =>
      git.held?.(signal) ?? actual.commonFolderPath(folder, signal),
  };
});

const run = promisify(execFile);

async function repository() {
  const base = await realpath(await mkdtemp(join(tmpdir(), "satellite-own-")));
  const repo = join(base, "repo");
  const config = join(base, "gitconfig");
  await writeFile(config, "[user]\n\tname = Satellite Test\n\temail = test@example.invalid\n");
  const kept = Object.entries(process.env).filter(
    (entry): entry is [string, string] =>
      entry[1] !== undefined && !entry[0].toUpperCase().startsWith("GIT_"),
  );
  const env = { ...Object.fromEntries(kept), GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: "1" };
  const git = async (...args: string[]) =>
    (await run("git", ["-C", repo, ...args], { env })).stdout.trim();
  await run("git", ["init", "-q", "-b", "main", repo], { env });
  await git("commit", "-q", "--allow-empty", "-m", "one");
  const add = (name: string) => git("worktree", "add", "-q", "-b", name, join(repo, name));
  const shown = async () => {
    const list = await readChangeList(
      repo,
      await git("rev-parse", "HEAD"),
      new AbortController().signal,
    );
    const status = await readStatus(repo);
    const listed = await listWorktrees(repo);
    return {
      rows: list.kind === "files" ? list.records.map((record) => record.path) : list.reason,
      count: await changedCount(repo, status, listed),
      status: status?.entries.map((entry) => entry.path),
      named: listed?.worktrees.filter((worktree) => !worktree.prunable).length,
    };
  };
  return { base, repo, git, add, shown, env };
}

describe("worktrees inside the folder", { timeout: 60_000 }, () => {
  it("hides the repository's own worktrees", async () => {
    const { add, shown } = await repository();
    await add("plain");
    expect(await shown()).toEqual({ rows: [], count: 0, status: ["plain/"], named: 2 });
  });

  it("hides a worktree whose links are relative", async (context) => {
    const { repo, git, add, shown } = await repository();
    await git("config", "worktree.useRelativePaths", "true");
    await add("related");
    const link = await readFile(join(repo, "related", ".git"), "utf8");
    if (!link.startsWith("gitdir: ../")) context.skip("this git writes no relative links");
    expect(await shown()).toEqual({ rows: [], count: 0, status: ["related/"], named: 2 });
  });

  it.skipIf(process.platform === "win32")(
    "shows another repository whose link git reads differently from its text",
    async () => {
      const { base, repo, add, shown } = await repository();
      const other = await repository();
      await other.git("worktree", "add", "-q", "-b", "a", join(other.base, "a"));
      await add("a");
      await rename(join(repo, "a"), join(base, "moved"));
      await mkdir(join(repo, "a"));
      await mkdir(join(other.repo, "deep", "dir"), { recursive: true });
      await symlink(join(other.repo, "deep", "dir"), join(repo, "a", "x"));
      const links = [
        "x/../../.git/worktrees/a",
        `${repo}/a/x/../../.git/worktrees/a`,
        `${other.repo}/.git/worktrees/a\0/../../../../../../..${repo}/.git/worktrees/a`,
      ];
      for (const link of links) {
        await writeFile(join(repo, "a", ".git"), `gitdir: ${link}\n`);
        expect(await shown(), JSON.stringify(link)).toMatchObject({ rows: ["a"], count: 1 });
      }
    },
  );

  it("shows another repository in the place of a worktree git still lists", async () => {
    const { base, repo, add, shown, env } = await repository();
    await add("fix");
    await rename(join(repo, "fix"), join(base, "moved"));
    await run("git", ["init", "-q", join(repo, "fix")], { env });
    expect(await shown()).toEqual({ rows: ["fix"], count: 1, status: ["fix/"], named: 2 });
  });

  it("shows a worktree of another repository in the place of one git still lists", async () => {
    const { base, repo, add, shown } = await repository();
    const other = await repository();
    await add("fix");
    await rename(join(repo, "fix"), join(base, "moved"));
    await other.git("worktree", "add", "-q", "-b", "theirs", join(repo, "fix"));
    expect(await shown()).toEqual({ rows: ["fix"], count: 1, status: ["fix/"], named: 2 });
  });

  it("shows a folder that only points at the shared git folder", async () => {
    const { base, repo, add, shown } = await repository();
    await add("fix");
    await rename(join(repo, "fix"), join(base, "moved"));
    await mkdir(join(repo, "fix"));
    await writeFile(join(repo, "fix", ".git"), `gitdir: ${join(repo, ".git")}\n`);
    await writeFile(join(repo, "fix", "extra.js"), "extra\n");
    expect(await shown()).toEqual({ rows: ["fix"], count: 1, status: ["fix/"], named: 2 });
  });

  it("shows a copy of one worktree in the place of another", async () => {
    const { base, repo, add, shown } = await repository();
    await add("a");
    await add("b");
    await rename(join(repo, "b"), join(base, "moved"));
    await cp(join(repo, "a"), join(repo, "b"), { recursive: true });
    await writeFile(join(repo, "b", "extra.js"), "extra\n");
    expect(await shown()).toEqual({ rows: ["b"], count: 1, status: ["a/", "b/"], named: 3 });
  });

  it.skipIf(process.platform === "win32")(
    "never waits on a repository whose config never answers",
    async () => {
      const { base, repo, add, shown, env } = await repository();
      await add("a");
      await add("b");
      await rename(join(repo, "a"), join(base, "moved"));
      const other = join(base, "other");
      await run("git", ["init", "-q", `--separate-git-dir=${other}`, join(repo, "a")], { env });
      await rename(join(other, "config"), join(base, "config"));
      await run("mkfifo", [join(other, "config")]);
      const began = performance.now();
      expect(await shown()).toMatchObject({ rows: ["a"], count: 1 });
      expect(performance.now() - began).toBeLessThan(4000);
    },
  );

  it.skipIf(process.platform === "win32")(
    "never opens a pipe in the place of a link, in the worktree or in its record",
    async () => {
      const { base, repo, add } = await repository();
      await add("a");
      await add("b");
      const listed = await listWorktrees(repo);
      const links = [join(repo, "a", ".git"), join(repo, ".git", "worktrees", "b", "gitdir")];
      for (const [index, link] of links.entries()) {
        await rename(link, join(base, `link-${String(index)}`));
        await run("mkfifo", [link]);
      }
      expect([...(await ownWorktreeEntries(repo, ["a/", "b/"], listed))]).toEqual([]);
    },
  );

  it.each(["outside", "//satellite.invalid/share", "\\\\satellite.invalid\\share"])(
    "never touches what a link names outside the trusted folders, %s",
    async (elsewhere) => {
      const { base, repo, add } = await repository();
      await add("a");
      await add("b");
      const target = elsewhere === "outside" ? join(base, "outside") : elsewhere;
      const back = join(repo, ".git", "worktrees", "b", "gitdir");
      const listed = await listWorktrees(repo);
      const link = join(repo, "a", ".git");
      await rename(link, join(base, "link"));
      await writeFile(link, `gitdir: ${target}/worktrees/a\n`);
      await writeFile(back, `${target}/b/.git\n`);
      files.touched = [];
      expect([...(await ownWorktreeEntries(repo, ["a/", "b/"], listed))]).toEqual([]);
      expect(files.touched).toEqual(expect.arrayContaining([link, back]));
      expect(files.touched.filter((path) => /outside|satellite\.invalid/.test(path))).toEqual([]);
    },
  );

  it("shows a worktree reached through a link", async () => {
    const { base, repo, git } = await repository();
    await git("worktree", "add", "-q", "-b", "a", join(repo, "trees", "a"));
    const listed = await listWorktrees(repo);
    expect([...(await ownWorktreeEntries(repo, ["trees/a/"], listed))]).toEqual(["trees/a/"]);
    await rename(join(repo, "trees"), join(base, "trees"));
    await symlink(join(base, "trees"), join(repo, "trees"), "junction");
    files.touched = [];
    expect([...(await ownWorktreeEntries(repo, ["trees/a/"], listed))]).toEqual([]);
    expect(files.touched.filter((path) => path.endsWith(".git"))).toEqual([]);
  });

  it("never takes an entry spelled otherwise than git lists it", async () => {
    const { repo, add } = await repository();
    await add("fix");
    const listed = await listWorktrees(repo);
    files.touched = [];
    expect([...(await ownWorktreeEntries(repo, ["FIX/"], listed))]).toEqual([]);
    expect(files.touched).toEqual([repo]);
  });

  it("marks the folder stuck only when a late git still has not ended in time", async () => {
    const { repo, add } = await repository();
    await add("a");
    const listed = await listWorktrees(repo);
    const asked = Promise.withResolvers<undefined>();
    const ended = Promise.withResolvers<undefined>();
    let stop: AbortSignal | undefined;
    git.held = (signal) => {
      stop = signal;
      asked.resolve(undefined);
      return ended.promise;
    };
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const read = ownWorktreeEntries(repo, ["a/"], listed);
      await asked.promise;
      vi.advanceTimersByTime(gitReadMs);
      expect([...(await read)]).toEqual([]);
      expect(stop?.aborted).toBe(true);
      await vi.advanceTimersByTimeAsync(gitReadMs - 1);
      expect(rootsWithStuckReads.has(repo)).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(rootsWithStuckReads.has(repo)).toBe(true);
      ended.resolve(undefined);
      await vi.waitUntil(() => !rootsWithStuckReads.has(repo));
    } finally {
      vi.useRealTimers();
      git.held = undefined;
    }
  });

  it.each(["late", "stopped"])("hides nothing and starts nothing more once %s", async (how) => {
    const { repo, add } = await repository();
    for (const name of ["a", "b", "c"]) await add(name);
    const listed = await listWorktrees(repo);
    const entries = ["a/", "b/", "c/"];
    expect([...(await ownWorktreeEntries(repo, entries, listed))]).toEqual(entries);
    const reached = Promise.withResolvers<undefined>();
    const held = Promise.withResolvers<undefined>();
    files.held = (path) => {
      if (path !== join(repo, "b", ".git")) return undefined;
      reached.resolve(undefined);
      return held.promise;
    };
    files.touched = [];
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const stop = new AbortController();
      const read = ownWorktreeEntries(repo, entries, listed, stop.signal);
      await reached.promise;
      const before = [...files.touched];
      if (how === "late") {
        vi.advanceTimersByTime(gitReadMs);
        expect([...(await read)]).toEqual([]);
        expect(rootsWithStuckReads.has(repo)).toBe(true);
        expect([...(await ownWorktreeEntries(repo, entries, listed))]).toEqual([]);
      } else stop.abort();
      held.resolve(undefined);
      expect([...(await read)]).toEqual([]);
      await vi.waitUntil(() => !rootsWithStuckReads.has(repo));
      expect(files.touched).toEqual(before);
    } finally {
      vi.useRealTimers();
      files.held = undefined;
    }
  });
});

describe("the text of a link", () => {
  const here = "C:\\work\\repo\\trees\\a";
  const records = ["C:\\work\\repo\\.git\\worktrees"];

  it("tells apart paths that differ by more than a drive letter or a form of one name", () => {
    expect(spelledPath("c:/work/Repo", "win32")).toBe(spelledPath("C:\\work\\Repo", "win32"));
    expect(spelledPath("C:/work/repo", "win32")).not.toBe(spelledPath("C:/WORK/repo", "win32"));
    expect(spelledPath("/cafe\u0301", "darwin")).toBe(spelledPath("/caf\u00e9", "darwin"));
    expect(spelledPath("/cafe\u0301", "linux")).not.toBe(spelledPath("/caf\u00e9", "linux"));
    expect(spelledPath("/vol/WS", "darwin")).not.toBe(spelledPath("/vol/ws", "darwin"));
  });

  it("takes a record by its name only, in the trusted folder or its alias", () => {
    const named = (text: string) => recordName(here, text, records, "win32");
    expect(named("c:/work/repo/.git/worktrees/a")).toBe("a");
    expect(named("C:/Work/repo/.git/worktrees/a")).toBeUndefined();
    expect(named("C:..\\..\\.git\\worktrees\\a")).toBeUndefined();
    expect(named("../../.git/worktrees/a")).toBe("a");
    expect(named("\\\\host\\share\\worktrees\\a")).toBeUndefined();
    expect(named("//host/share/repo/.git/worktrees/a")).toBeUndefined();
    expect(named("\\\\?\\C:\\work\\repo\\.git\\worktrees\\a")).toBeUndefined();
    expect(named("C:/work/repo/.git/worktrees/a:b")).toBeUndefined();
    expect(named("C:/work/repo/.git/worktrees/LONGNA~1")).toBeUndefined();
    expect(named("C:/work/repo/.git/worktrees")).toBeUndefined();
    expect(named("x/../../../.git/worktrees/a")).toBeUndefined();
    expect(named("x\\..\\..\\..\\.git\\worktrees\\a")).toBeUndefined();
    expect(named("../../.git/worktrees/b/../a")).toBeUndefined();
    const share = ["\\\\host\\share\\.git\\worktrees"];
    expect(recordName(here, "//host/share/.git/worktrees/a", share, "win32")).toBe("a");
    expect(recordName(here, "//other/share/.git/worktrees/a", share, "win32")).toBeUndefined();
    const aliases = ["/tmp/repo/.git/worktrees", "/private/tmp/repo/.git/worktrees"];
    expect(recordName("/x", "/tmp/repo/.git/worktrees/a", aliases, "darwin")).toBe("a");
    expect(recordName("/x", "/private/tmp/repo/.git/worktrees/a", aliases, "darwin")).toBe("a");
    expect(recordName("/x", "/net/host/repo/.git/worktrees/a", aliases, "darwin")).toBeUndefined();
  });

  it("takes a way back only to the worktree's own link or its alias", () => {
    const record = `${records[0] ?? ""}\\a`;
    const links = [`${here}\\.git`];
    expect(namesLink(record, "c:/work/repo/trees/a/.git", links, "win32")).toBe(true);
    expect(namesLink(record, "../../../trees/a/.git", links, "win32")).toBe(true);
    expect(namesLink(record, "x/../../../../trees/a/.git", links, "win32")).toBe(false);
    expect(namesLink(record, "//host/share/trees/a/.git", links, "win32")).toBe(false);
    expect(namesLink(record, "\\\\.\\C:\\work\\repo\\trees\\a\\.git", links, "win32")).toBe(false);
  });
});

it("keeps a folder stuck until every read there answers", async () => {
  const first = Promise.withResolvers<undefined>();
  const second = Promise.withResolvers<undefined>();
  markStuck("/stuck", first.promise);
  markStuck("/stuck", second.promise);
  first.resolve(undefined);
  await first.promise;
  expect(rootsWithStuckReads.has("/stuck")).toBe(true);
  second.resolve(undefined);
  await second.promise;
  expect(rootsWithStuckReads.has("/stuck")).toBe(false);
});
