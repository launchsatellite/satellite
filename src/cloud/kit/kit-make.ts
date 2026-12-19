import { spawn } from "node:child_process";
import { appendFile, mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { parseGhAuthStatus } from "../../main/tools/gh-auth.ts";
import type { KitCall } from "../kit-calls.ts";
import {
  deckFolder,
  dropFolder,
  home,
  kitHome,
  makeFolders,
  projectFolder,
  projectsFolder,
  sessionsFolder,
} from "./kit-folders.ts";
import { readRecord, recordFile, writeRecord, type CopyRecord } from "./kit-project.ts";
import { run } from "./kit-run.ts";

const signInFiles = [
  ".claude/.credentials.json",
  ".codex/auth.json",
  ".grok/auth.json",
  ".config/gh/hosts.yml",
  ".git-credentials",
  ".npmrc",
];
const cloneMs = 60 * 60_000;
const setupMs = 60 * 60_000;
const signInPollMs = 2000;
const makerLock = join(kitHome, "make.lock");
const setupLog = join(kitHome, "setup.log");
const account = z.object({
  id: z.int().positive(),
  login: z.string().regex(/^[A-Za-z0-9-]{1,39}$/),
  name: z.string().max(200).nullable(),
});

export async function githubAccount(): Promise<{ account: string | null } | null> {
  const status = await run("gh", ["auth", "status", "--hostname", "github.com"]);
  const read = parseGhAuthStatus(status);
  return read.state === "signed-in" ? { account: read.account } : null;
}

async function nameCommits(): Promise<void> {
  const email = await run("git", ["config", "--global", "user.email"]);
  if (email.stdout.trim() !== "") return;
  const answer = await run("gh", ["api", "user"], { timeoutMs: 20_000 });
  let parsed: unknown;
  try {
    parsed = JSON.parse(answer.stdout);
  } catch {
    return;
  }
  const user = account.safeParse(parsed);
  if (!user.success) return;
  const { id, login, name } = user.data;
  await run("git", ["config", "--global", "user.name", name ?? login]);
  const address = `${String(id)}+${login}@users.noreply.github.com`;
  await run("git", ["config", "--global", "user.email", address]);
}

async function runSetup(record: CopyRecord): Promise<boolean> {
  await writeFile(setupLog, "", { mode: 0o600 });
  const result = await run("bash", ["-lc", record.setup], {
    folder: projectFolder(record.repository),
    timeoutMs: setupMs,
  });
  await appendFile(setupLog, `${result.stdout}${result.stderr}`);
  return result.exitCode === 0;
}

export function startMaker(record: CopyRecord): void {
  if ((record.step === "ready" || record.step === "failed") && record.setupState !== "running") {
    return;
  }
  const child = spawn(
    "flock",
    ["-n", makerLock, process.execPath, process.argv[1] ?? "", "make", "{}"],
    { cwd: home, detached: true, stdio: "ignore" },
  );
  child.once("error", () => undefined);
  child.unref();
}

async function startFresh(): Promise<void> {
  await dropFolder(recordFile);
  for (const file of signInFiles) await dropFolder(join(home, file));
  await dropFolder(sessionsFolder);
  await makeFolders();
}

export async function prepare({ copy, repository, setup }: KitCall<"prepare">): Promise<void> {
  const known = await readRecord();
  const same = known?.copy === copy && known.repository === repository;
  if (same && known.step !== "failed") {
    startMaker(known);
    return;
  }
  if (!same) await startFresh();
  if (repository === null) {
    await mkdir(deckFolder, { recursive: true, mode: 0o700 });
    await writeRecord({ copy, repository, setup: "", step: "ready", setupState: "none" });
    return;
  }
  const record: CopyRecord = { copy, repository, setup, step: "github", setupState: "none" };
  await writeRecord(record);
  startMaker(record);
}

export async function repeatSetup(setup: string): Promise<void> {
  const record = await readRecord();
  if (record?.step !== "ready" || record.repository === null || record.setupState === "running") {
    throw new Error("This copy isn't ready to run its setup.");
  }
  const next: CopyRecord = { ...record, setup, setupState: setup === "" ? "none" : "running" };
  await writeRecord(next);
  startMaker(next);
}

export async function make(): Promise<void> {
  let record = await readRecord();
  if (record?.repository === undefined || record.repository === null) return;
  const move = async (change: Partial<CopyRecord>) => {
    if (record === undefined) return;
    record = { ...record, ...change };
    await writeRecord(record);
  };
  const { repository } = record;
  if (record.step === "github") {
    while ((await githubAccount()) === null) await delay(signInPollMs);
    await run("gh", ["auth", "setup-git", "--hostname", "github.com"]);
    await nameCommits();
    await move({ step: "clone" });
  }
  if (record.step === "clone") {
    const folder = projectFolder(repository);
    await mkdir(projectsFolder, { recursive: true });
    const making = `${folder}.making`;
    await rm(making, { recursive: true, force: true });
    const there = await stat(folder).then(
      () => true,
      () => false,
    );
    const cloned = there
      ? { exitCode: 0 }
      : await run("gh", ["repo", "clone", repository, making], { timeoutMs: cloneMs });
    if (cloned.exitCode !== 0) {
      await move({ step: "failed" });
      return;
    }
    if (!there) await rename(making, folder);
    await move(record.setup === "" ? { step: "ready" } : { step: "setup", setupState: "running" });
  }
  if (record.setupState === "running") {
    const done = await runSetup(record);
    await move({ step: "ready", setupState: done ? "done" : "failed" });
  }
}
