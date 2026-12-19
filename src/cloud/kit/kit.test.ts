import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { copyReport, kitArguments, type KitVerb } from "../kit-calls.ts";

const kit = fileURLToPath(new URL("./kit.ts", import.meta.url));
const copy = "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11";
const prepared = { copy, repository: "acme/shop", setup: "echo made > made.txt" };
const gh = `#!/bin/sh
case "$1 $2" in
  "auth status") echo "  Logged in to github.com account octocat (keyring)" ;;
  "api user") echo '{"id":583231,"login":"octocat","name":null}' ;;
  "repo clone") git clone -q "$SEED" "$4" ;;
esac
`;

function machine() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "satellite-kit-")));
  const bin = join(home, "bin");
  const seed = join(home, "seed");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), gh);
  chmodSync(join(bin, "gh"), 0o755);
  const env = {
    HOME: home,
    SEED: seed,
    PATH: `${bin}${delimiter}${process.env["PATH"] ?? ""}`,
    GIT_CONFIG_NOSYSTEM: "1",
  };
  const author = ["-c", "user.name=octocat", "-c", "user.email=octocat@example.com"];
  const git = (folder: string, ...args: string[]) =>
    execFileSync("git", [...author, "-C", folder, ...args], { env, encoding: "utf8" });
  mkdirSync(seed);
  git(seed, "init", "-q", "-b", "main");
  writeFileSync(join(seed, "README.md"), "Shop\n");
  git(seed, "add", ".");
  git(seed, "commit", "-qm", "chore: start");
  const call = (verb: KitVerb, request: object, input = "") =>
    spawnSync(process.execPath, [kit, verb, JSON.stringify(request)], {
      env,
      input,
      encoding: "utf8",
    });
  const report = () =>
    copyReport.parse(JSON.parse(call("report", { since: null, waitMs: 0 }).stdout));
  return { home, git, call, report };
}

describe.skipIf(process.platform === "win32")("the script in a copy", () => {
  it("clones, runs the setup and shows the project with its worktrees", () => {
    const { home, git, call, report } = machine();
    expect(call("prepare", prepared).status).toBe(0);
    expect(call("make", {}).status).toBe(0);
    const folder = join(home, "projects", "shop");
    git(folder, "worktree", "add", "-q", "-b", "fix/cart", ".claude/worktrees/cart");
    const seen = report();
    expect(seen).toMatchObject({ step: "ready", setup: "done", github: { account: "octocat" } });
    expect(seen.workspaces).toMatchObject([
      { key: "main", branch: "main", changed: 1, folder },
      { name: "cart", branch: "fix/cart", inside: "main" },
    ]);
    expect(seen.unpushed).toEqual(["main"]);

    const workspace = { projectId: copy, workspace: "main" };
    const request = { workspace, view: "uncommitted", path: "made.txt" };
    const diff = call("ask", { channel: "changes.file", request });
    expect(JSON.parse(diff.stdout)).toEqual({
      ok: true,
      value: { kind: "text", original: "", modified: "made\n" },
    });
  }, 60_000);

  it("drops the sign-ins and the record it was copied with, and only then", () => {
    const { home, call, report } = machine();
    const signIn = join(home, ".claude", ".credentials.json");
    mkdirSync(join(home, ".claude"));
    writeFileSync(signIn, "{}");
    call("prepare", { copy: "deck", repository: null, setup: "" });
    expect(existsSync(signIn)).toBe(false);
    writeFileSync(signIn, "{}");
    call("prepare", { copy: "deck", repository: null, setup: "" });
    expect(existsSync(signIn)).toBe(true);
    call("prepare", prepared);
    expect(existsSync(signIn)).toBe(false);
    expect(report().step).toBe("github");
  }, 60_000);

  it("answers only the requests it lists", () => {
    const { call } = machine();
    call("prepare", { copy: "deck", repository: null, setup: "" });
    expect(call("ask", { channel: "projects.remove", request: {} }).status).toBe(1);
    expect(() => kitArguments("close", { id: "x; rm" })).toThrow();
  }, 60_000);
});
