import { spawn } from "node:child_process";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { ghLogin, ghNoreply } from "../../shared/bridge-contract.ts";
import { parseGhAuthStatus } from "../../main/tools/gh-auth.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { problemChars, type KitCall } from "../kit-calls.ts";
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
import {
  readRecord,
  readVariables,
  recordFile,
  variablesFile,
  writeRecord,
  type CopyRecord,
} from "./kit-project.ts";
import { run, runIntoLog } from "./kit-run.ts";

const signInFiles = [
  ".claude/.credentials.json",
  ".codex/auth.json",
  ".codex/.credentials.json",
  ".grok/auth.json",
  ".config/gh/hosts.yml",
  ".git-credentials",
  ".config/git/credentials",
  ".gitconfig",
  ".config/git/config",
  ".netrc",
];
const claudeSignInKeys = ["primaryApiKey", "oauthAccount", "customApiKeyResponses"];
const npmKept = /^\s*(?:prefix|cache)\s*=/;
const cloneMs = 60 * 60_000;
const setupMs = 60 * 60_000;
const signInPollMs = 2000;
const makerLock = join(kitHome, "make.lock");
const prepareLock = join(kitHome, "prepare.lock");
const lockWaitMs = 25_000;
const lockStaleMs = 2 * 60_000;
const lockEveryMs = 100;
const setupLog = join(kitHome, "setup.log");
const account = z.object({
  id: z.int().positive(),
  login: z.string().regex(ghLogin),
  name: z.string().max(200).nullable(),
});

export async function githubAccount(): Promise<{ account: string | null } | null> {
  const status = await run("gh", ["auth", "status", "--hostname", "github.com"]);
  const read = parseGhAuthStatus(status);
  return read.state === "signed-in" ? { account: read.account } : null;
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function nameCommits(): Promise<void> {
  const email = await run("git", ["config", "--global", "user.email"]);
  const address = email.stdout.trim();
  if (address !== "" && !ghNoreply.test(address)) return;
  const answer = await run("gh", ["api", "user"], { timeoutMs: 20_000 });
  const user = account.safeParse(parsedJson(answer.stdout));
  if (!user.success) {
    if (address === "") return;
    await run("git", ["config", "--global", "--unset", "user.name"]);
    await run("git", ["config", "--global", "--unset", "user.email"]);
    return;
  }
  const { id, login, name } = user.data;
  await run("git", ["config", "--global", "user.name", name ?? login]);
  const next = `${String(id)}+${login}@users.noreply.github.com`;
  await run("git", ["config", "--global", "user.email", next]);
}

export async function useAccount(): Promise<void> {
  await run("gh", ["auth", "setup-git", "--hostname", "github.com"]);
  await nameCommits();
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

async function rewrite(path: string, change: (text: string) => string): Promise<void> {
  const text = await readFile(path, "utf8").catch(() => undefined);
  if (text === undefined) return;
  try {
    await writeFile(path, change(text), { mode: 0o600 });
  } catch {
    await dropFolder(path);
  }
}

function withoutClaudeSignIn(text: string): string {
  const settings = z.record(z.string(), z.unknown()).parse(JSON.parse(text));
  const kept = Object.entries(settings).filter(([key]) => !claudeSignInKeys.includes(key));
  return JSON.stringify(Object.fromEntries(kept));
}

async function startFresh(): Promise<void> {
  await dropFolder(recordFile);
  await dropFolder(variablesFile);
  for (const file of signInFiles) await dropFolder(join(home, file));
  await rewrite(join(home, ".claude.json"), withoutClaudeSignIn);
  await rewrite(join(home, ".npmrc"), (text) =>
    text
      .split("\n")
      .filter((line) => npmKept.test(line))
      .join("\n"),
  );
  await dropFolder(sessionsFolder);
  await makeFolders();
}

function lastLine(text: string): string | null {
  const line = text.trim().split("\n").at(-1) ?? "";
  return line === "" ? null : visibleText(line).slice(0, problemChars);
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "EPERM";
  }
}

async function isStale(): Promise<boolean> {
  const held = await stat(prepareLock).catch(() => undefined);
  if (held === undefined) return false;
  if (Date.now() - held.mtimeMs > lockStaleMs) return true;
  const pid = Number(await readFile(prepareLock, "utf8").catch(() => ""));
  return Number.isInteger(pid) && pid > 0 && !isRunning(pid);
}

async function alone(work: () => Promise<void>): Promise<void> {
  const until = Date.now() + lockWaitMs;
  for (;;) {
    try {
      const file = await open(prepareLock, "wx", 0o600);
      await file.writeFile(String(process.pid));
      await file.close();
      break;
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
      if (await isStale()) await rm(prepareLock, { force: true });
      else if (Date.now() > until) {
        throw new Error("This copy is still being prepared.", { cause: error });
      } else await delay(lockEveryMs);
    }
  }
  try {
    await work();
  } finally {
    await rm(prepareLock, { force: true });
  }
}

export function prepare(call: KitCall<"prepare">): Promise<void> {
  return alone(() => prepareAlone(call));
}

async function prepareAlone({ copy, repository, setup }: KitCall<"prepare">): Promise<void> {
  const known = await readRecord();
  if (known?.copy === copy && known.step !== "failed") {
    startMaker(known);
    return;
  }
  if (known?.copy !== copy) await startFresh();
  if (repository === null) {
    await mkdir(deckFolder, { recursive: true, mode: 0o700 });
    await writeRecord({
      copy,
      repository,
      setup: "",
      step: "ready",
      setupState: "none",
      problem: null,
    });
    return;
  }
  const record: CopyRecord = {
    copy,
    repository,
    setup: setup ?? known?.setup ?? "",
    step: "github",
    setupState: "none",
    problem: null,
  };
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
    await useAccount();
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
      ? { exitCode: 0, stderr: "" }
      : await run("gh", ["repo", "clone", repository, making], { timeoutMs: cloneMs });
    if (cloned.exitCode !== 0) {
      await move({ step: "failed", problem: lastLine(cloned.stderr) });
      return;
    }
    if (!there) await rename(making, folder);
    await move(record.setup === "" ? { step: "ready" } : { step: "setup", setupState: "running" });
  }
  if (record.setupState === "running") {
    const { setup } = record;
    const exitCode = await readVariables()
      .then((variables) =>
        runIntoLog("bash", ["-lc", setup], {
          folder: projectFolder(repository),
          timeoutMs: setupMs,
          log: setupLog,
          variables,
        }),
      )
      .catch(() => 127);
    await move({ step: "ready", setupState: exitCode === 0 ? "done" : "failed" });
  }
}
