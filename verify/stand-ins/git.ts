import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const args = process.argv.slice(2);
const home = process.env["SATELLITE_HOME"] ?? "";

function claimedVersion(): string | undefined {
  try {
    return readFileSync(join(home, "git-version"), "utf8").trim();
  } catch {
    return undefined;
  }
}

function runGit(asked: readonly string[]): void {
  const run = spawnSync("git", asked, { stdio: "inherit" });
  process.exitCode = run.status ?? 1;
}

function marked(name: string): boolean {
  return existsSync(join(home, name)) && !existsSync(join(home, "clone-works"));
}

async function clone(address: string, target: string): Promise<void> {
  if (marked("clone-waits")) process.on("SIGHUP", () => undefined);
  const half = join(target, "half");
  while (marked("clone-waits")) {
    writeFileSync(half, "");
    await delay(20);
  }
  rmSync(half, { force: true });
  if (marked("clone-fails")) {
    process.stderr.write("fatal: could not read Username for 'https://github.com'\n");
    process.exitCode = 128;
    return;
  }
  runGit(["clone", "--quiet", "--", join(home, "..", "repo"), target]);
  if (process.exitCode !== 0) return;
  runGit(["-C", target, "remote", "set-url", "origin", address]);
}

const old = args.includes("--write-tree") && claimedVersion() !== undefined;
if (old) {
  process.stderr.write("usage: git merge-tree [<options>] <branch1> <branch2>\n");
  process.exitCode = 129;
} else if (args.at(-6) === "clone") {
  await clone(args.at(-2) ?? "", args.at(-1) ?? "");
} else {
  runGit(args);
}
