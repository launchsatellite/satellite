import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { readFileSync, unlinkSync } from "node:fs";
import { randomUUID } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  open,
  readFile,
  realpath,
  rename,
  rm,
  unlink,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { constants, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { stripVTControlCharacters } from "node:util";
import type { Terminal } from "@xterm/xterm";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { z } from "zod";
import { endWindowsTree } from "../src/main/platform/process-tree.ts";
import { createInterfaceFile, fileVersion } from "../src/main/state/interface-file.ts";
import { buildRepo, withoutGitVariables, writeInside } from "./repo-recipe.ts";
import { seedExtensions } from "./seed-extensions.ts";
import {
  homeVariables,
  loadScenario,
  strippedPrefixes,
  strippedVariables,
  type Scenario,
} from "./scenario.ts";
import { standInAccountFile } from "./stand-ins/stand-in-account.ts";
import { readStandInEvents, writtenLines, type StandInEvent } from "./stand-ins/stand-in-log.ts";

export type AppTarget =
  { kind: "built" } | { kind: "dev" } | { kind: "packaged"; executable: string };
export interface LaunchOptions {
  scenario: string;
  target: AppTarget;
  realClaude?: boolean;
  keep?: boolean;
}
export type DragStep = "over" | "drop";
interface CloseResult {
  exitedOnItsOwn: boolean;
  leftover?: string;
}
export type RecordedNotice = z.infer<typeof recordedNotice>;
export interface AppSession {
  readonly page: Page;
  readonly pid: number | undefined;
  home: string;
  repo: string;
  userHome: string;
  gitEnv: Record<string, string>;
  folder(name: string): string;
  answerFolderDialog(path: string | undefined): Promise<void>;
  answerImageDialog(path: string | undefined): Promise<void>;
  dropFolder(path: string): Promise<void>;
  drag(step: DragStep, testId: string): Promise<void>;
  openedLinks(): Promise<string[]>;
  copiedNames(): Promise<string[]>;
  updateLog(): Promise<string[]>;
  answerUpdates(answer: string): Promise<void>;
  mark(name: string): Promise<void>;
  notices(): Promise<RecordedNotice[]>;
  standInEvents(): Promise<StandInEvent[]>;
  consoleErrors: string[];
  screenshot(name: string): Promise<string>;
  relaunch(whileClosed?: (exit: string) => Promise<void>): Promise<void>;
  quit(): Promise<void>;
  close(): Promise<CloseResult>;
}
export interface WindowTree {
  aria: string;
  testIds: { testId: string; visible: boolean; text: string }[];
}
export interface RunningApp {
  child?: ChildProcess;
  browser?: Browser;
  page?: Page;
  output: string;
}
interface AppPaths {
  home: string;
  repo: string;
  userHome: string;
  gitConfig: string;
  log: string;
  networkLog: string;
  dialog: string;
  imageDialog: string;
  links: string;
  copies: string;
  notices: string;
  updates: string;
  missingClaude: string | undefined;
  missingCodex: string | undefined;
  missingGrok: string | undefined;
  vercel: string;
  gitStandIn: boolean;
  environment: Readonly<Record<string, string>>;
}
interface AppCommand {
  file: string;
  args: string[];
  cwd: string;
  origin: string;
}

const recordedNotice = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("notice"), title: z.string(), body: z.string() }),
  z.strictObject({ kind: z.literal("close") }),
  z.strictObject({ kind: z.literal("badge"), count: z.int() }),
  z.strictObject({ kind: z.literal("question"), message: z.string() }),
]);
const repoRoot = join(import.meta.dirname, "..");
const electronVite = join(repoRoot, "node_modules/electron-vite/bin/electron-vite.js");
const devElectron = join(import.meta.dirname, "dev-electron.ts");
export const startTimeoutMs = 60_000;
const exitTimeoutMs = 10_000;
const pageCallTimeoutMs = 5_000;
const outputTailLength = 4000;
const consoleErrorLimit = 200;
const textLimit = 2000;
const devToolsLine = /DevTools listening on (ws:\/\/\S+)/;
export const shotName = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const stopSignals: NodeJS.Signals[] =
  process.platform === "win32"
    ? ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]
    : ["SIGINT", "SIGTERM", "SIGHUP"];
export const cleanups = new Set<() => Promise<unknown>>();
const startedApps = new Set<ChildProcess>();
let signalHandlersInstalled = false;
let stopping = false;

const outputFolder = join(repoRoot, "verify-output");
const lockFile = join(outputFolder, "run.lock");
const pasteAlphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
let lockHeld = false;

export const outputDir = outputFolder;
export const folderTarget = /^[a-z0-9-]+(?:\/[a-z0-9.-]+)*$/;

async function stopForSignal(signal: NodeJS.Signals): Promise<void> {
  if (stopping) return;
  stopping = true;
  await Promise.allSettled([...cleanups].map((cleanup) => cleanup()));
  process.exit(128 + constants.signals[signal]);
}

function killStartedAppsNow(): void {
  for (const child of startedApps) {
    const pid = child.pid;
    if (pid === undefined || hasExited(child)) continue;
    if (process.platform === "win32") {
      const taskkill = join(process.env["SystemRoot"] ?? "C:\\Windows", "System32", "taskkill.exe");
      spawnSync(taskkill, ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
      continue;
    }
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
  }
}

export function stopOnSignals(): void {
  if (signalHandlersInstalled) return;
  signalHandlersInstalled = true;
  process.on("exit", killStartedAppsNow);
  for (const signal of stopSignals) {
    process.on(signal, () => {
      void stopForSignal(signal);
    });
  }
}

function releaseLock(): void {
  try {
    if (readFileSync(lockFile, "utf8") === String(process.pid)) unlinkSync(lockFile);
  } catch {
    return;
  }
}

async function takeLock(): Promise<boolean> {
  try {
    const handle = await open(lockFile, "wx");
    await handle.writeFile(String(process.pid));
    await handle.close();
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "EEXIST") return false;
    throw error;
  }
}

async function holdCheckoutLock(): Promise<void> {
  if (lockHeld) return;
  await mkdir(outputDir, { recursive: true });
  if (!(await takeLock())) {
    const owner = Number(await readFile(lockFile, "utf8").catch(() => ""));
    if (Number.isInteger(owner) && owner > 0 && isProcessAlive(owner)) {
      throw new Error(
        `another verify run (process ${String(owner)}) is using this checkout. Wait for it to finish or run from your own worktree.`,
      );
    }
    await unlink(lockFile).catch(() => undefined);
    if (!(await takeLock())) throw new Error("another verify run took this checkout just now");
  }
  lockHeld = true;
  process.once("exit", releaseLock);
}

function command(target: AppTarget, repo: string, networkLog: string): AppCommand {
  const switches = ["--remote-debugging-port=0", `--log-net-log=${networkLog}`];
  const origin = "app://satellite";
  if (target.kind === "built") {
    return { file: electronBinary(), args: [repoRoot, ...switches], cwd: repo, origin };
  }
  if (target.kind === "packaged") {
    return { file: target.executable, args: switches, cwd: repo, origin };
  }
  return {
    file: process.execPath,
    args: [electronVite, "dev", "--entry", devElectron, "--", repo, ...switches],
    cwd: repoRoot,
    origin: "http://localhost:",
  };
}

function standIn(tool: "claude" | "codex" | "grok" | "gh" | "git" | "vercel"): string {
  return JSON.stringify([process.execPath, join(import.meta.dirname, "stand-ins", `${tool}.ts`)]);
}

export function isStripped(key: string): boolean {
  const upper = key.toUpperCase();
  return (
    strippedVariables.has(upper) || strippedPrefixes.some((prefix) => upper.startsWith(prefix))
  );
}

function appEnvironment(
  options: LaunchOptions,
  {
    home,
    userHome,
    gitConfig,
    log,
    dialog,
    imageDialog,
    links,
    copies,
    notices,
    updates,
    missingClaude,
    missingCodex,
    missingGrok,
    vercel,
    gitStandIn,
    environment,
  }: AppPaths,
): Record<string, string | undefined> {
  const keepsUserHome = options.realClaude === true;
  const env: Record<string, string | undefined> = Object.fromEntries(
    Object.entries(withoutGitVariables(process.env)).filter(
      ([key]) => !isStripped(key) && (keepsUserHome || !homeVariables.has(key.toUpperCase())),
    ),
  );
  Object.assign(env, environment);
  if (options.target.kind === "dev") env["ELECTRON_EXEC_PATH"] = process.execPath;
  env["GIT_CONFIG_GLOBAL"] = gitConfig;
  env["GIT_CONFIG_NOSYSTEM"] = "1";
  env["SATELLITE_HOME"] = home;
  env["SATELLITE_VERIFY_DRIVER_PID"] = String(process.pid);
  env["SATELLITE_VERIFY_SCENARIO"] = options.scenario;
  env["SATELLITE_VERIFY_LOG"] = log;
  env["SATELLITE_VERIFY_FOLDER_DIALOG"] = dialog;
  env["SATELLITE_VERIFY_PROFILE_DIALOG"] = dialog;
  env["SATELLITE_VERIFY_IMAGE_DIALOG"] = imageDialog;
  env["SATELLITE_VERIFY_LINKS"] = links;
  env["SATELLITE_VERIFY_TRASH"] = join(home, "..", "trash.txt");
  env["SATELLITE_VERIFY_COPIES"] = copies;
  env["SATELLITE_VERIFY_NOTICES"] = notices;
  env["SATELLITE_VERIFY_UPDATES"] = updates;
  env["SATELLITE_GH"] = standIn("gh");
  if (gitStandIn) env["SATELLITE_GIT"] = standIn("git");
  if (!keepsUserHome) {
    env["HOME"] = userHome;
    if (process.platform === "win32") env["USERPROFILE"] = userHome;
  }
  env["SATELLITE_CODEX"] =
    missingCodex === undefined ? standIn("codex") : JSON.stringify([missingCodex]);
  env["SATELLITE_GROK"] =
    missingGrok === undefined ? standIn("grok") : JSON.stringify([missingGrok]);
  env["SATELLITE_VERCEL"] = vercel;
  if (missingClaude !== undefined) env["SATELLITE_CLAUDE"] = JSON.stringify([missingClaude]);
  else if (options.realClaude !== true) env["SATELLITE_CLAUDE"] = standIn("claude");
  return env;
}

function hasExited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

function killTree(child: ChildProcess): void {
  const pid = child.pid;
  if (pid === undefined) return;
  if (process.platform !== "win32") {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
    return;
  }
  if (hasExited(child)) return;
  void endWindowsTree(pid);
}

async function waitForExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  if (hasExited(child)) return true;
  const exited = new Promise<boolean>((resolve) =>
    child.once("exit", () => {
      resolve(true);
    }),
  );
  return Promise.race([exited, delay(timeoutMs, false, { ref: false })]);
}

function waitForDevTools(child: ChildProcess, output: () => string): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      fail(`the app printed no DevTools address within ${String(startTimeoutMs / 1000)} seconds`);
    }, startTimeoutMs);
    const onData = (): void => {
      const match = devToolsLine.exec(output());
      if (match?.[1] === undefined) return;
      cleanup();
      resolve(match[1]);
    };
    const onExit = (code: number | null): void => {
      fail(`the app exited with code ${String(code)} before it opened`);
    };
    const onError = (error: Error): void => {
      fail(`the app could not start. ${error.message}`);
    };
    function cleanup(): void {
      clearTimeout(timer);
      child.stderr?.off("data", onData);
      child.off("exit", onExit);
      child.off("error", onError);
    }
    function fail(reason: string): void {
      cleanup();
      reject(new Error(reason));
    }
    child.stderr?.on("data", onData);
    child.once("exit", onExit);
    child.once("error", onError);
  });
}

function recipeGitEnv(temp: string) {
  return {
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: join(temp, "gitconfig"),
    GIT_TERMINAL_PROMPT: "0",
  };
}

async function prepareFolders(
  temp: string,
  { home, repo, userHome, updates }: AppPaths,
  scenario: Scenario,
): Promise<void> {
  const gitEnv = recipeGitEnv(temp);
  if (scenario.updates !== undefined) await writeFile(updates, JSON.stringify(scenario.updates));
  await mkdir(home);
  await mkdir(repo);
  await mkdir(userHome);
  for (const file of scenario.home ?? []) await writeInside(home, file.path, file.content);
  for (const file of scenario.userHome ?? []) {
    await writeInside(userHome, file.path, file.content);
  }
  const noIgnores = join(temp, "git-ignore");
  await writeFile(noIgnores, "");
  await writeFile(
    gitEnv.GIT_CONFIG_GLOBAL,
    `[user]\n\tname = Satellite Verify\n\temail = verify@satellite.invalid\n[core]\n\texcludesFile = ${noIgnores.replaceAll("\\", "/")}\n`,
  );
  for (const folder of scenario.folders ?? []) {
    const target = join(temp, "folders", folder.name);
    await mkdir(target, { recursive: true });
    await buildRepo(target, folder.steps, gitEnv);
  }
  await buildRepo(repo, scenario.repo, gitEnv);
  if (scenario.extensions !== undefined) await seedExtensions(temp, home, scenario.extensions);
  if (scenario.workspaces === undefined) return;
  const projectId = await seedWorkspaces(home, repo, scenario, gitEnv);
  await seedProfiles(home, userHome, projectId, scenario);
}

async function seedProfiles(
  home: string,
  userHome: string,
  projectId: string,
  scenario: Scenario,
): Promise<void> {
  if (scenario.profiles === undefined) return;
  const profiles = [];
  const used = [];
  for (const { onProject, claude, codex, ...profile } of scenario.profiles) {
    const id = randomUUID();
    const parts: Record<"claude" | "codex", string | null> = { claude: null, codex: null };
    for (const [tool, part] of [
      ["claude", claude],
      ["codex", codex],
    ] as const) {
      if (part === null) continue;
      const folder = join(userHome, ".satellite", "profiles", id, tool);
      await mkdir(folder, { recursive: true, mode: 0o700 });
      if (part.account !== null) {
        await writeFile(join(folder, standInAccountFile), JSON.stringify(part.account));
      }
      parts[tool] = await realpath(folder);
    }
    profiles.push({ id, ...profile, parts });
    if (onProject) used.push({ projectId, profileId: id });
  }
  await writeFile(join(home, "profiles.json"), JSON.stringify({ version: 1, profiles }));
  await writeFile(join(home, "project-profiles.json"), JSON.stringify({ version: 1, used }));
}

async function pinProject(home: string, projectId: string): Promise<void> {
  const { state } = await createInterfaceFile(home).load();
  await writeFile(
    join(home, "interface.json"),
    JSON.stringify({ version: fileVersion, ...state, pinned: [projectId] }),
  );
}

async function seedWorkspaces(
  home: string,
  repo: string,
  scenario: Scenario,
  gitEnv: Record<string, string>,
): Promise<string> {
  const workspaces: { id: string; name: string; path: string; branch: string }[] = [];
  for (const { name, steps } of scenario.workspaces ?? []) {
    const folder = join(home, "worktrees", "repo", name);
    await buildRepo(
      repo,
      [{ git: ["branch", "--no-track", name, "HEAD"] }, { git: ["worktree", "add", folder, name] }],
      gitEnv,
    );
    await buildRepo(folder, steps, gitEnv);
    workspaces.push({ id: randomUUID(), name, path: await realpath(folder), branch: name });
  }
  const project = { id: randomUUID(), path: await realpath(repo), workspaces };
  await writeFile(join(home, "projects.json"), JSON.stringify({ version: 2, projects: [project] }));
  await pinProject(home, project.id);
  if (scenario.held === undefined) return project.id;
  const held = scenario.held.map(({ workspace, knownId }) => {
    const found = workspaces.find(({ name }) => name === workspace);
    if (found === undefined) {
      throw new Error(`the scenario holds ${workspace}, which it never makes`);
    }
    const { id, path: folder } = found;
    return { id, folder, sessionId: randomUUID(), pid: knownId ? process.pid : 0 };
  });
  const last = held.map(({ id, sessionId }) => ({
    projectId: project.id,
    workspace: id,
    sessionId,
  }));
  const holds = held.map(({ sessionId, folder, pid }) => ({
    launch: randomUUID(),
    sessionId,
    folder,
    pid,
    host: 0,
    before: null,
    after: null,
    lost: Date.now(),
    timer: 0,
  }));
  await writeFile(join(home, "sessions.json"), JSON.stringify({ version: 2, last, holds }));
  return project.id;
}

export async function forceStop(child: ChildProcess): Promise<void> {
  killTree(child);
  await waitForExit(child, exitTimeoutMs);
  child.stdout?.destroy();
  child.stderr?.destroy();
}

export async function removeTemp(
  temp: string,
  keep: boolean | undefined,
): Promise<string | undefined> {
  if (keep === true) return undefined;
  try {
    await rm(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    return undefined;
  } catch {
    return temp;
  }
}

function appPage(browser: Browser, origin: string): Page | undefined {
  return browser
    .contexts()
    .flatMap((context) => context.pages())
    .find((candidate) => candidate.url().startsWith(origin));
}

async function findAppPage(browser: Browser, origin: string): Promise<Page> {
  const deadline = Date.now() + startTimeoutMs;
  while (Date.now() < deadline) {
    if (!browser.isConnected()) throw new Error("the app closed before its page appeared");
    const page = appPage(browser, origin);
    if (page !== undefined) return page;
    await delay(100);
  }
  throw new Error(`no page with origin ${origin} appeared`);
}

function recordErrors(context: BrowserContext, consoleErrors: string[]): void {
  const record = (text: string): void => {
    if (consoleErrors.length < consoleErrorLimit) consoleErrors.push(text);
  };
  context.on("console", (message) => {
    if (message.type() === "error") record(message.text());
  });
  context.on("weberror", (error) => {
    record(error.error().message);
  });
}

export function stopAtExit(child: ChildProcess): void {
  startedApps.add(child);
  child.once("exit", () => {
    startedApps.delete(child);
  });
}

export async function startWindow(
  { file, args, cwd, origin }: AppCommand,
  env: Record<string, string | undefined>,
  running: RunningApp,
  consoleErrors: string[],
): Promise<Page> {
  running.output = "";
  const child = spawn(file, args, {
    cwd,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    detached: process.platform !== "win32",
    windowsHide: true,
  });
  running.child = child;
  stopAtExit(child);
  const collect = (chunk: Buffer): void => {
    running.output = (running.output + chunk.toString()).slice(-outputTailLength);
  };
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);
  const address = await waitForDevTools(child, () => running.output);
  const browser = await chromium.connectOverCDP(address, { timeout: startTimeoutMs });
  running.browser = browser;
  for (const context of browser.contexts()) recordErrors(context, consoleErrors);
  const page = await findAppPage(browser, origin);
  await page.emulateMedia({ colorScheme: null, reducedMotion: "reduce" });
  const protocol = await page.context().newCDPSession(page);
  await protocol.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  running.page = page;
  return page;
}

async function startApp(
  options: LaunchOptions,
  paths: AppPaths,
  running: RunningApp,
  consoleErrors: string[],
): Promise<Page> {
  const started = command(options.target, paths.repo, paths.networkLog);
  const page = await startWindow(started, appEnvironment(options, paths), running, consoleErrors);
  await page.getByTestId("app-window").waitFor({ timeout: startTimeoutMs });
  return page;
}

export async function stopApp(running: RunningApp): Promise<boolean> {
  const { child, browser, page } = running;
  await withTimeout(
    page?.evaluate(() => {
      window.close();
    }) ?? Promise.resolve(),
    pageCallTimeoutMs,
    "closing the window",
  ).catch(() => undefined);
  const exitedOnItsOwn = child === undefined ? true : await waitForExit(child, exitTimeoutMs);
  if (child !== undefined) await forceStop(child);
  await withTimeout(
    browser?.close() ?? Promise.resolve(),
    pageCallTimeoutMs,
    "disconnecting",
  ).catch(() => undefined);
  return exitedOnItsOwn;
}

const dragEvents = {
  over: ["dragEnter", "dragOver"],
  drop: ["dragEnter", "dragOver", "drop"],
} as const;

async function dragOn(page: Page, step: DragStep, testId: string, files: string[]): Promise<void> {
  const box = await page.getByTestId(testId).boundingBox();
  if (box === null) throw new Error(`${testId} is not on screen to drop on`);
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height / 2);
  const data = { items: [], files, dragOperationsMask: 1 };
  const protocol = await page.context().newCDPSession(page);
  try {
    for (const type of dragEvents[step]) {
      await protocol.send("Input.dispatchDragEvent", { type, x, y, data });
    }
  } finally {
    await protocol.detach();
  }
}

export class LaunchFailure extends Error {
  output = "";
  consoleErrors: string[] = [];
  tree: WindowTree | string | undefined;
  home: string | undefined;
  repo: string | undefined;
}

export function errorReason(error: unknown): string {
  return stripVTControlCharacters(error instanceof Error ? error.message : String(error));
}

export function withTimeout<T>(promise: Promise<T>, timeoutMs: number, what: string): Promise<T> {
  const controller = new AbortController();
  const timeout = delay(timeoutMs, undefined, { signal: controller.signal }).then(() => {
    throw new Error(`${what} did not finish within ${String(timeoutMs / 1000)} seconds`);
  });
  return Promise.race([promise, timeout]).finally(() => {
    controller.abort();
  });
}

export async function readTree(page: Page): Promise<WindowTree> {
  const aria = await page.locator("body").ariaSnapshot({ timeout: pageCallTimeoutMs });
  const testIds = await withTimeout(
    page.locator("[data-testid]").evaluateAll(
      (elements, limit) =>
        elements.map((element) => {
          const box = element.getBoundingClientRect();
          const terminal = [
            ...element.querySelectorAll<HTMLElement & { terminal?: Terminal }>("[data-renderer]"),
          ].find((host) => host.checkVisibility())?.terminal;
          const rows = [];
          for (let row = 0; terminal !== undefined && row < terminal.rows; row += 1) {
            const buffer = terminal.buffer.active;
            rows.push(buffer.getLine(buffer.viewportY + row)?.translateToString(true) ?? "");
          }
          const shown = element instanceof HTMLElement ? element.innerText : element.textContent;
          const text = terminal === undefined ? shown : [...rows, shown].join("\n");
          return {
            testId: element.getAttribute("data-testid") ?? "",
            visible:
              box.width > 0 &&
              box.height > 0 &&
              element.checkVisibility({ visibilityProperty: true }),
            text: text.slice(0, limit),
          };
        }),
      textLimit,
    ),
    pageCallTimeoutMs,
    "reading the window",
  );
  return { aria, testIds };
}

export function electronBinary(): string {
  const binary: unknown = createRequire(import.meta.url)("electron");
  if (typeof binary !== "string") throw new Error("the electron package did not name its binary");
  return binary;
}

export async function buildApp(): Promise<void> {
  stopOnSignals();
  await holdCheckoutLock();
  const child = spawn(process.execPath, [electronVite, "build"], {
    cwd: repoRoot,
    stdio: ["ignore", 2, 2],
  });
  const cleanup = async (): Promise<void> => {
    child.kill("SIGKILL");
    await waitForExit(child, exitTimeoutMs);
  };
  cleanups.add(cleanup);
  try {
    const code = await new Promise<number | null>((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", resolve);
    });
    if (code !== 0) throw new Error(`electron-vite build failed with code ${String(code)}`);
  } finally {
    cleanups.delete(cleanup);
  }
}

export async function launchApp(options: LaunchOptions): Promise<AppSession> {
  stopOnSignals();
  if (options.target.kind !== "packaged") await holdCheckoutLock();
  const { scenario } = await loadScenario(options.scenario);
  const temp = await realpath(await mkdtemp(join(tmpdir(), "satellite-verify-")));
  const home = join(temp, "home");
  const repo = join(temp, "repo");
  const userHome = join(temp, "user-home");
  const log = join(temp, "stand-ins.jsonl");
  const networkLog = join(temp, "network-log.json");
  const dialog = join(temp, "folder-dialog.txt");
  const imageDialog = join(temp, "image-dialog.txt");
  const links = join(temp, "links.txt");
  const copies = join(temp, "copies.jsonl");
  const notices = join(temp, "notices.jsonl");
  const updates = join(temp, "updates.json");
  const missingClaude = "missing" in scenario.claude ? join(temp, "missing-claude") : undefined;
  const missingCodex = scenario.codex === undefined ? join(temp, "missing-codex") : undefined;
  const missingGrok = scenario.grok === undefined ? join(temp, "missing-grok") : undefined;
  const gitConfig = recipeGitEnv(temp).GIT_CONFIG_GLOBAL;
  const missingVercel = JSON.stringify([join(temp, "missing-vercel")]);
  const vercel =
    scenario.vercel === undefined || "missing" in scenario.vercel
      ? missingVercel
      : standIn("vercel");
  const gitStandIn = scenario.gitStandIn === true;
  const paths = {
    home,
    repo,
    userHome,
    gitConfig,
    log,
    networkLog,
    dialog,
    imageDialog,
    links,
    copies,
    notices,
    updates,
    missingClaude,
    missingCodex,
    missingGrok,
    vercel,
    gitStandIn,
    environment: scenario.environment ?? {},
  };
  const shots = join(
    outputDir,
    `${options.scenario}-${new Date().toISOString().replace(/[:.]/g, "-")}`,
  );
  const consoleErrors: string[] = [];
  const running: RunningApp = { output: "" };
  const abandon = async (): Promise<string | undefined> => {
    if (running.child !== undefined) await forceStop(running.child);
    await withTimeout(
      running.browser?.close() ?? Promise.resolve(),
      pageCallTimeoutMs,
      "disconnecting",
    ).catch(() => undefined);
    return removeTemp(temp, options.keep);
  };
  cleanups.add(abandon);
  let page: Page;
  try {
    await prepareFolders(temp, paths, scenario);
    page = await startApp(options, paths, running, consoleErrors);
  } catch (error) {
    const failure = new LaunchFailure(errorReason(error), { cause: error });
    failure.output = running.output;
    failure.consoleErrors = consoleErrors;
    failure.tree =
      running.page === undefined
        ? undefined
        : await readTree(running.page).catch((treeError: unknown) => errorReason(treeError));
    failure.home = home;
    failure.repo = repo;
    await abandon();
    cleanups.delete(abandon);
    throw failure;
  }
  let closing: Promise<CloseResult> | undefined;
  let relaunching: Promise<void> | undefined;
  const relaunchOnce = async (whileClosed?: (exit: string) => Promise<void>): Promise<void> => {
    const { child } = running;
    const how = (await stopApp(running)) ? "exited within" : "still running after";
    const exit = `${how} 10 seconds, then code ${String(child?.exitCode)}, signal ${String(child?.signalCode)}`;
    running.child = undefined;
    running.browser = undefined;
    running.page = undefined;
    await whileClosed?.(exit);
    if (closing !== undefined) throw new Error("the app was closed during the restart");
    page = await startApp(options, paths, running, consoleErrors);
  };
  const closeOnce = async (): Promise<CloseResult> => {
    const exitedOnItsOwn = await stopApp(running);
    if (relaunching !== undefined) {
      await relaunching.catch(() => undefined);
      await stopApp(running);
    }
    const leftover = await removeTemp(temp, options.keep);
    cleanups.delete(abandon);
    return leftover === undefined ? { exitedOnItsOwn } : { exitedOnItsOwn, leftover };
  };
  return {
    get page() {
      return page;
    },
    get pid() {
      return running.child?.pid;
    },
    home,
    repo,
    userHome,
    gitEnv: recipeGitEnv(temp),
    folder(name) {
      const segments = name.split("/");
      if (!folderTarget.test(name) || segments.some((part) => part === "." || part === "..")) {
        throw new Error(`folder ${name} must be kebab-case segments joined by /`);
      }
      return join(temp, "folders", ...segments);
    },
    answerFolderDialog: (path) => writeFile(dialog, path ?? ""),
    answerImageDialog: (path) => writeFile(imageDialog, path ?? ""),
    dropFolder: (path) => dragOn(page, "drop", "column-centre", [path]),
    drag: (step, testId) => dragOn(page, step, testId, [join(repo, "README.md")]),
    async mark(name) {
      if (!/^[a-z][a-z0-9-]{0,40}$/.test(name))
        throw new Error("a mark is a short kebab-case name");
      await writeFile(join(home, name), "");
    },
    async openedLinks() {
      const text = await readFile(links, "utf8").catch(() => "");
      return writtenLines(text);
    },
    async answerUpdates(answer) {
      const current = z
        .object({ version: z.string() })
        .parse(JSON.parse(await readFile(updates, "utf8")));
      await writeFile(`${updates}.next`, JSON.stringify({ answer, version: current.version }));
      await rename(`${updates}.next`, updates);
    },
    async updateLog() {
      return writtenLines(await readFile(`${updates}.log`, "utf8").catch(() => ""));
    },
    async copiedNames() {
      const text = await readFile(copies, "utf8").catch(() => "");
      return writtenLines(text).map((line) => z.string().parse(JSON.parse(line)));
    },
    async notices() {
      const text = await readFile(notices, "utf8").catch((error: unknown) => {
        if (error instanceof Error && "code" in error && error.code === "ENOENT") return "";
        throw error;
      });
      return writtenLines(text).map((line) => recordedNotice.parse(JSON.parse(line)));
    },
    consoleErrors,
    standInEvents: () => readStandInEvents(log),
    async screenshot(name) {
      if (!shotName.test(name)) throw new Error(`screenshot name ${name} must be kebab-case`);
      const path = join(shots, `${name}.png`);
      await mkdir(shots, { recursive: true });
      await page.screenshot({ path, timeout: startTimeoutMs });
      return path;
    },
    relaunch(whileClosed) {
      if (closing !== undefined) return Promise.reject(new Error("the app is already closed"));
      relaunching = relaunchOnce(whileClosed);
      return relaunching;
    },
    async quit() {
      const { child } = running;
      if (process.platform === "win32") throw new Error("quit sends SIGTERM, which Windows lacks");
      if (child === undefined || hasExited(child)) return;
      child.kill("SIGTERM");
      if (!(await waitForExit(child, exitTimeoutMs))) {
        throw new Error("the app was still running 10 seconds after SIGTERM");
      }
    },
    close() {
      closing ??= closeOnce();
      return closing;
    },
  };
}

export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "EPERM";
  }
}

export function generatedText(size: number): string {
  return pasteAlphabet.repeat(Math.ceil(size / pasteAlphabet.length)).slice(0, size);
}

export async function pasteIntoFocus(page: Page, text: string): Promise<string | undefined> {
  const target = await page.evaluate((data) => {
    const active = document.activeElement;
    if (active === null || active === document.body) return null;
    const transfer = new DataTransfer();
    transfer.setData("text/plain", data);
    active.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }),
    );
    return active.closest("[data-testid]")?.getAttribute("data-testid") ?? "";
  }, text);
  return target ?? undefined;
}

export async function chooseOption(page: Page, testId: string, label: string): Promise<void> {
  await page.getByTestId(testId).click();
  const options = page.getByTestId(`${testId}-options`);
  await options.getByRole("option", { name: label, exact: true }).click();
  await options.waitFor({ state: "hidden" });
}

export async function shownOption(page: Page, testId: string): Promise<string> {
  return (await page.getByTestId(testId).innerText()).trim();
}
