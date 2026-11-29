import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it, vi } from "vitest";
import { readChangeList } from "../changes/change-list.ts";
import { changedCount, readStatus } from "./changed-files.ts";
import { ownWorktreeEntries } from "./own-worktrees.ts";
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
  it("hides the repository's own worktrees, however their links are written", async () => {
    const { repo, git, add, shown } = await repository();
    await add("plain");
    await git("config", "worktree.useRelativePaths", "true");
    await add("related");
    expect(await shown()).toEqual({
      rows: [],
      count: 0,
      status: ["plain/", "related/"],
      named: 3,
    });
    const links = await Promise.all(
      ["plain", "related"].map((name) => readFile(join(repo, name, ".git"), "utf8")),
    );
    expect(links[0]).toContain(".git/worktrees/plain");
  });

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
});
