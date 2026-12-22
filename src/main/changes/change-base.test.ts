import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it, vi } from "vitest";
import { currentBranch, headOid, mergeBase, resolveBase as resolve } from "./change-base.ts";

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

async function resolveBase(root: string, folder: string, into: string | null = null) {
  const [head = null, branch = null] = await Promise.all([headOid(folder), currentBranch(folder)]);
  return resolve(root, folder, { head, branch, into });
}

async function sandbox() {
  const base = await realpath(await mkdtemp(join(tmpdir(), "satellite-base-")));
  const config = join(base, "gitconfig");
  await writeFile(config, "[user]\n\tname = Satellite Test\n\temail = test@example.invalid\n");
  const kept = Object.entries(process.env).filter(
    (entry): entry is [string, string] =>
      entry[1] !== undefined && !entry[0].toUpperCase().startsWith("GIT_"),
  );
  const env = { ...Object.fromEntries(kept), GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: "1" };
  const git = async (folder: string, ...args: string[]) =>
    (await run("git", ["-C", folder, ...args], { env })).stdout.trim();
  const repository = async (name: string) => {
    const folder = join(base, name);
    await run("git", ["init", "-q", "-b", "main", folder], { env });
    await writeFile(join(folder, "file.txt"), `${name}\n`);
    await git(folder, "add", ".");
    await git(folder, "commit", "-q", "-m", name);
    return folder;
  };
  return { base, env, git, repository };
}

describe("resolveBase", { timeout: 30_000 }, () => {
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "answers failed, never another branch, when the remote's default cannot be read",
    async () => {
      const { base, env, git, repository } = await sandbox();
      const upstream = await repository("upstream");
      const clone = join(base, "clone");
      await run("git", ["clone", "-q", upstream, clone], { env });
      const head = join(clone, ".git", "refs", "remotes", "origin", "HEAD");
      await chmod(head, 0o000);
      expect(await git(clone, "branch", "--show-current")).toBe("main");
      expect(await resolveBase(clone, clone)).toEqual({ kind: "failed" });
      await chmod(head, 0o600);
    },
  );

  it("compares with the remote's default branch when git knows it", async () => {
    const { base, env, git, repository } = await sandbox();
    const upstream = await repository("upstream");
    const clone = join(base, "clone");
    await run("git", ["clone", "-q", upstream, clone], { env });
    const folder = join(base, "work");
    await git(clone, "worktree", "add", "-q", "-b", "work", folder);
    const oid = await git(clone, "rev-parse", "refs/remotes/origin/main");
    const expected = {
      kind: "base",
      base: { ref: "refs/remotes/origin/main", name: "origin/main", branch: "main", oid },
    };
    expect(await resolveBase(clone, folder)).toEqual(expected);
    expect(await resolveBase(clone, clone)).toEqual(expected);
    await git(clone, "update-ref", "-d", "refs/remotes/origin/main");
    expect(await resolveBase(clone, folder)).toEqual({ kind: "none", why: "gone" });
  });

  it("falls back to the main folder's branch without a remote", async () => {
    const { base, git, repository } = await sandbox();
    const root = await repository("root");
    const folder = join(base, "work");
    await git(root, "worktree", "add", "-q", "-b", "work", folder);
    await writeFile(join(folder, "file.txt"), "changed\n");
    await git(folder, "commit", "-q", "-am", "work");
    expect(await resolveBase(root, folder)).toEqual({
      kind: "base",
      base: {
        ref: "refs/heads/main",
        name: "main",
        branch: "main",
        oid: await git(root, "rev-parse", "main"),
      },
    });
    expect(await currentBranch(folder)).toBe("work");
    await git(root, "switch", "-q", "--detach");
    expect(await currentBranch(root)).toBeNull();
    expect(await resolveBase(root, folder)).toEqual({ kind: "none", why: "main-detached" });
  });

  it("compares a fresh workspace with what the remote holds when git records no default for it", async () => {
    const { base, env, git, repository } = await sandbox();
    const root = await repository("root");
    const bare = join(base, "bare.git");
    await run("git", ["init", "-q", "--bare", "-b", "main", bare], { env });
    await git(root, "remote", "add", "origin", bare);
    const folder = join(base, "work");
    const local = await git(root, "rev-parse", "main");
    await git(root, "worktree", "add", "-q", "-b", "early", join(base, "early"));
    expect(await resolveBase(root, join(base, "early"))).toEqual({
      kind: "base",
      base: { ref: "refs/heads/main", name: "main", branch: "main", oid: local },
    });
    await git(root, "push", "-q", "-u", "origin", "main");
    const mate = join(base, "mate");
    await run("git", ["clone", "-q", bare, mate], { env });
    await writeFile(join(mate, "file.txt"), "merged by someone else\n");
    await git(mate, "commit", "-q", "-am", "merged by someone else");
    await git(mate, "push", "-q");
    const merged = await git(mate, "rev-parse", "HEAD");
    await git(root, "fetch", "-q", bare, "+refs/heads/main:refs/remotes/origin/main");
    await git(root, "worktree", "add", "-q", "--no-track", "-b", "work", folder, "origin/main");
    expect(await resolveBase(root, folder)).toEqual({
      kind: "base",
      base: { ref: "refs/remotes/origin/main", name: "origin/main", branch: "main", oid: merged },
    });
    expect(await resolveBase(root, root)).toEqual({ kind: "none", why: "main-workspace" });
  });

  it("has no base for the main workspace without a remote", async () => {
    const { git, repository } = await sandbox();
    const root = await repository("root");
    expect(await resolveBase(root, root)).toEqual({ kind: "none", why: "main-workspace" });
    await git(root, "remote", "add", "origin", "https://example.invalid/repo.git");
    expect(await resolveBase(root, root)).toEqual({ kind: "none", why: "main-workspace" });
  });
});

describe("a workspace cut from another branch", { timeout: 60_000 }, () => {
  async function team() {
    const { base, env, git, repository } = await sandbox();
    const upstream = await repository("upstream");
    const commit = async (folder: string, name: string) => {
      await writeFile(join(folder, `${name}.txt`), `${name}\n`);
      await git(folder, "add", ".");
      await git(folder, "commit", "-q", "-m", name);
    };
    await git(upstream, "switch", "-q", "-c", "dev");
    await commit(upstream, "dev-work");
    await git(upstream, "switch", "-q", "main");
    const root = join(base, "root");
    await run("git", ["clone", "-q", upstream, root], { env });
    const cut = async (name: string, from: string) => {
      const folder = join(base, name);
      await git(root, "worktree", "add", "-q", "--no-track", "-b", name, folder, from);
      return folder;
    };
    const baseOf = async (folder: string, into?: string) => {
      const found = await resolveBase(root, folder, into);
      return found.kind === "base" ? found.base.name : found;
    };
    return { git, root, upstream, commit, cut, baseOf };
  }

  it("compares with the main folder's branch only while that branch is the closer one", async () => {
    const { git, root, upstream, commit, cut, baseOf } = await team();
    const work = await cut("work", "origin/dev");
    expect(await baseOf(work)).toBe("origin/main");
    await git(root, "switch", "-q", "dev");
    expect(await baseOf(work)).toBe("origin/dev");
    await commit(work, "mine");
    await commit(root, "unpushed");
    expect(await baseOf(work)).toBe("origin/dev");
    expect(await baseOf(await cut("other", "origin/main"))).toBe("origin/main");
    expect(await baseOf(root)).toBe("origin/main");
    await git(root, "switch", "-q", "--detach");
    expect(await baseOf(work)).toBe("origin/main");
    await git(root, "switch", "-q", "dev");
    await git(upstream, "merge", "-q", "--ff-only", "dev");
    await git(root, "fetch", "-q");
    expect(await baseOf(work)).toBe("origin/main");
  });

  it("takes a branch only this machine has, and never one cut from the workspace itself", async () => {
    const { git, root, commit, cut, baseOf } = await team();
    await git(root, "switch", "-q", "-c", "feature");
    await commit(root, "feature-work");
    const work = await cut("work", "feature");
    expect(await baseOf(work)).toBe("feature");
    await commit(work, "mine");
    expect(await baseOf(work)).toBe("feature");
    await git(root, "switch", "-q", "-c", "trying", "work");
    expect(await baseOf(work)).toBe("origin/main");
    await commit(work, "more");
    await commit(root, "on top");
    expect(await baseOf(work)).toBe("origin/main");
  });

  it("still knows a branch cut from the workspace after the workspace's last commit is amended", async () => {
    const { git, root, commit, cut, baseOf } = await team();
    const work = await cut("work", "origin/main");
    await commit(work, "one");
    await commit(work, "two");
    await git(root, "switch", "-q", "-c", "trying", "work");
    await git(work, "commit", "-q", "--amend", "-m", "two again");
    expect(await baseOf(work)).toBe("origin/main");
    await commit(work, "three");
    expect(await baseOf(work)).toBe("origin/main");
  });

  it.each(["rebase", "merge"])(
    "keeps the branch it came from after a %s, though this clone checked it out later",
    async (join) => {
      const { git, root, upstream, commit, cut, baseOf } = await team();
      const work = await cut("work", "origin/dev");
      await commit(work, "mine");
      await git(upstream, "switch", "-q", "dev");
      await commit(upstream, "dev-more");
      await git(root, "fetch", "-q");
      await git(root, "switch", "-q", "dev");
      expect(await baseOf(work)).toBe("origin/dev");
      await git(work, join, "-q", "origin/dev");
      expect(await baseOf(work)).toBe("origin/dev");
    },
  );

  it.each(["--ff", "--no-ff"])(
    "never takes a branch that merged the workspace with %s, which would hide its work",
    async (how) => {
      const { git, root, commit, cut, baseOf } = await team();
      const work = await cut("work", "origin/main");
      await commit(work, "one");
      await commit(work, "two: fast-forward");
      await git(root, "switch", "-q", "--no-track", "-c", "trying", "origin/main");
      expect(await baseOf(work)).toBe("origin/main");
      await git(root, "merge", "-q", how, "work");
      expect(await baseOf(work)).toBe("origin/main");
      await commit(work, "three");
      await commit(root, "on top");
      expect(await baseOf(work)).toBe("origin/main");
      await git(work, "merge", "-q", "trying");
      expect(await baseOf(work)).toBe("origin/main");
    },
  );

  it.each([
    ["merge", "-q", "helper"],
    ["pull", "-q", ".", "helper"],
    ["rebase", "-q", "helper"],
  ])("counts a helper branch's commits as the workspace's work after %s", async (...take) => {
    const { git, root, commit, cut, baseOf } = await team();
    const work = await cut("work", "origin/main");
    const helper = await cut("helper", "work");
    await commit(helper, "one");
    await commit(helper, "two");
    await git(work, ...take);
    await git(root, "switch", "-q", "--no-track", "-c", "trying", "origin/main");
    await git(root, "merge", "-q", "work");
    expect(await baseOf(work)).toBe("origin/main");
  });

  it.each([
    ["merge", "-q", "-m", "note", "feature"],
    ["pull", "-q", ".", "feature"],
    ["branch", "-m", "renamed"],
  ])("keeps the branch it came from when it only takes its commits with %s", async (...take) => {
    const { git, root, upstream, commit, cut, baseOf } = await team();
    await git(root, "switch", "-q", "-c", "feature", "origin/dev");
    const work = await cut("work", "feature");
    await commit(root, "feature-more");
    await git(work, ...take);
    expect(await baseOf(work)).toBe("feature");
    await commit(work, "undone");
    await git(work, "reset", "-q", "--soft", "HEAD~1");
    await commit(work, "mine");
    await commit(root, "feature-later");
    await commit(upstream, "main-more");
    await git(root, "fetch", "-q");
    await git(root, "merge", "-q", "origin/main");
    expect(await baseOf(work)).toBe("feature");
  });

  it.skipIf(process.platform === "win32")(
    "never runs a program the repository's config names while it looks for the closer branch",
    async () => {
      const { git, root, cut, baseOf } = await team();
      const marker = join(root, ".git", "ran");
      const program = join(root, ".git", "program");
      const signature = "-----BEGIN PGP SIGNATURE-----\\n\\nx\\n-----END PGP SIGNATURE-----\\n";
      const script = `#!/bin/sh\ncat >/dev/null\ntouch '${marker}'\nprintf -- '${signature}'\necho '[GNUPG:] SIG_CREATED ' >&2\n`;
      await writeFile(program, script, { mode: 0o700 });
      await git(root, "config", "gpg.program", program);
      await git(root, "switch", "-q", "-c", "feature");
      await git(root, "commit", "-q", "--allow-empty", "-S", "-m", "signed feature");
      const work = await cut("work", "feature");
      await git(work, "commit", "-q", "--allow-empty", "-S", "-m", "signed work");
      for (const key of ["core.pager", "diff.external", "core.fsmonitor"]) {
        await git(root, "config", key, program);
      }
      await git(root, "config", "log.showSignature", "true");
      await rm(marker);
      expect(await baseOf(work)).toBe("feature");
      expect(existsSync(marker)).toBe(false);
      await git(root, "log", "-1");
      expect(existsSync(marker)).toBe(true);
    },
  );

  it("compares with the pull request's base first, when this clone has it", async () => {
    const { root, cut, baseOf } = await team();
    const work = await cut("work", "origin/dev");
    expect(await baseOf(work, "dev")).toBe("origin/dev");
    expect(await baseOf(work, "never-fetched")).toBe("origin/main");
    expect(await baseOf(root, "dev")).toBe("origin/dev");
  });
});

describe("mergeBase", { timeout: 30_000 }, () => {
  it("answers unrelated histories as no merge base", async () => {
    const { base, env, git, repository } = await sandbox();
    const root = await repository("root");
    const first = await git(root, "rev-parse", "HEAD");
    await git(root, "switch", "-q", "--orphan", "other");
    await writeFile(join(root, "other.txt"), "other\n");
    await git(root, "add", "other.txt");
    await git(root, "commit", "-q", "-m", "other");
    const second = await git(root, "rev-parse", "HEAD");
    expect(await mergeBase(root, first, second)).toBeNull();
    expect(await mergeBase(root, first, first)).toBe(first);
    expect(await mergeBase(root, "HEAD", first)).toBeUndefined();
    expect(await mergeBase(root, "1".repeat(40), first)).toBeUndefined();
    const empty = join(base, "empty");
    await run("git", ["init", "-q", "-b", "main", empty], { env });
    expect(await headOid(empty)).toBeNull();
    expect(await headOid(root)).toBe(second);
  });
});
