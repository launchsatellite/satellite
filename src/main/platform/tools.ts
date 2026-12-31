import { spawn, type ChildProcess } from "node:child_process";
import { stat } from "node:fs/promises";
import { posix, win32 } from "node:path";
import { z } from "zod";
import { applyOverlay, type Overlay } from "../profiles/profile-environment.ts";
import { workspaceVariables } from "../workspaces/workspace-environment.ts";
import { findExecutable } from "./executable-search.ts";
import { isFullyQualified, isInsidePath, samePath } from "./paths.ts";
import { endUnixTree, endWindowsChild, forceKillGraceMs, treeKillBoundMs } from "./process-tree.ts";
import { freshUserEnvironment, userEnvironment } from "./user-environment.ts";

export type Tool = "git" | "gh" | "claude" | "codex" | "grok" | "vercel";
export type GitVariable = (typeof gitVariables)[number];
export type StopReason = "time" | "stopped" | "output";
export interface ResolvedCommand {
  readonly file: string;
  readonly args: readonly string[];
}
export interface RunOptions {
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
  readonly gitVariables?: Readonly<Partial<Record<GitVariable, string>>>;
  readonly gitConfig?: readonly (readonly [string, string])[];
  readonly bytes?: boolean;
  readonly input?: string;
  readonly cwd?: string;
  readonly overlay?: Overlay;
  readonly asSession?: boolean;
  readonly lookAgain?: boolean;
  readonly outputLimit?: number;
  readonly answersOnExit?: boolean;
  readonly onOutput?: (text: string, stream: "stdout" | "stderr") => void;
}
export interface ToolRun {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

export class AbandonedRun extends Error {
  readonly exited: Promise<void>;
  constructor(message: string, exited: Promise<void>) {
    super(message);
    this.exited = exited;
  }
}

export class ToolStopped extends Error {
  readonly reason: StopReason;
  constructor(message: string, reason: StopReason) {
    super(message);
    this.reason = reason;
  }
}

const toolOverrideVariables: Readonly<Partial<Record<Tool, string>>> = {
  git: "SATELLITE_GIT",
  gh: "SATELLITE_GH",
  claude: "SATELLITE_CLAUDE",
  codex: "SATELLITE_CODEX",
  grok: "SATELLITE_GROK",
  vercel: "SATELLITE_VERCEL",
};

const appLaunchKeys = new Set([
  "APPIMAGE",
  "APPDIR",
  "ARGV0",
  "OWD",
  "CHROME_DESKTOP",
  "ORIGINAL_XDG_CURRENT_DESKTOP",
]);
const appImageLists = new Set(["PATH", "LD_LIBRARY_PATH", "GSETTINGS_SCHEMA_DIR", "XDG_DATA_DIRS"]);
const workspaceKeys = new Set<string>(Object.values(workspaceVariables));
const gitDroppedKeys = new Set([
  "LANGUAGE",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_CONFIG",
  "GIT_CONFIG_PARAMETERS",
  "GIT_CONFIG_COUNT",
  "GIT_OBJECT_DIRECTORY",
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_IMPLICIT_WORK_TREE",
  "GIT_GRAFT_FILE",
  "GIT_INDEX_FILE",
  "GIT_NO_REPLACE_OBJECTS",
  "GIT_REPLACE_REF_BASE",
  "GIT_PREFIX",
  "GIT_SHALLOW_FILE",
  "GIT_COMMON_DIR",
  "GIT_ASKPASS",
  "SSH_ASKPASS",
]);
const ghSteeringKeys = [
  "GH_DEBUG",
  "DEBUG",
  "GH_FORCE_TTY",
  "CLICOLOR_FORCE",
  "GH_HOST",
  "GH_REPO",
  "GH_PAGER",
  "PAGER",
  "GH_BROWSER",
  "BROWSER",
  "GH_EDITOR",
];
const gitPromptless = {
  GIT_TERMINAL_PROMPT: "0",
  GCM_INTERACTIVE: "false",
  SSH_ASKPASS_REQUIRE: "never",
};
const ghQuiet = {
  GH_PROMPT_DISABLED: "1",
  GH_NO_UPDATE_NOTIFIER: "1",
  GH_NO_EXTENSION_UPDATE_NOTIFIER: "1",
  GH_TELEMETRY: "false",
  NO_COLOR: "1",
  ...gitPromptless,
  GIT_OPTIONAL_LOCKS: "0",
  GIT_CONFIG_COUNT: "1",
  GIT_CONFIG_KEY_0: "core.fsmonitor",
  GIT_CONFIG_VALUE_0: "",
};
const vercelPrefixes = ["VERCEL_", "__VERCEL_", "NOW_"];
const vercelQuiet = {
  NO_COLOR: "1",
  VERCEL_TELEMETRY_DISABLED: "1",
  VERCEL_TOKEN_STORAGE: "keyring",
};
const gitQuiet = { LC_ALL: "C", GIT_NO_LAZY_FETCH: "1", ...gitPromptless };
const gitVariables = [
  "GIT_NO_LAZY_FETCH",
  "GIT_NO_REPLACE_OBJECTS",
  "GIT_GRAFT_FILE",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_CONFIG_GLOBAL",
  "GIT_CONFIG_SYSTEM",
] as const;
const gitReplacedKeys = new Set([...gitDroppedKeys, ...Object.keys(gitQuiet)]);
const ghReplacedKeys = new Set([...ghSteeringKeys, ...gitDroppedKeys, ...Object.keys(ghQuiet)]);
const proxyKeys = ["HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"];
const noProxyKeys = ["NO_PROXY", "no_proxy"];
const claudeHostKeys = new Set([
  "CLAUDECODE",
  "CLAUDE_CODE_CHILD_SESSION",
  "CLAUDE_CODE_SSE_PORT",
  "CLAUDE_CODE_ENTRYPOINT",
  "CLAUDE_CODE_BRIDGE_SESSION_ID",
  "CLAUDE_CODE_SESSION_ID",
  "CLAUDE_CODE_MESSAGING_SOCKET",
  "CLAUDE_CODE_MESSAGING_TOKEN",
  "CLAUDE_EFFORT",
  "CLAUDE_JOB_DIR",
  "CLAUDE_PID",
  "CLAUDE_CODE_EXECPATH",
  "CLAUDE_CODE_CHILD_NOTES_DIR",
  "CLAUDE_CODE_SESSION_ATTENDED",
  "TERM_PROGRAM",
  "TERM_PROGRAM_VERSION",
  "TERM_SESSION_ID",
  "ITERM_SESSION_ID",
  "LC_TERMINAL",
  "KITTY_WINDOW_ID",
  "KITTY_PID",
  "KITTY_LISTEN_ON",
  "KITTY_PUBLIC_KEY",
  "WT_SESSION",
  "TMUX",
  "TMUX_PANE",
  "STY",
]);
const editorPrefix = "VSCODE_";
const loopback = "127.0.0.1";
const outputLimit = 16 * 1024 * 1024;
const lateOutputMs = 500;
const settleGraceMs = treeKillBoundMs + 1000;
const overrideSchema = z.tuple([z.string().min(1)], z.string().min(1));

function stopChild(child: ChildProcess, exited: Promise<void>): void {
  const pid = child.pid;
  if (pid === undefined) return;
  const gone = child.exitCode !== null || child.signalCode !== null;
  if (process.platform !== "win32") void endUnixTree(pid, exited, forceKillGraceMs, gone);
  else void endWindowsChild(child);
}

function without(env: Record<string, string>, keys: Set<string>): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !keys.has(key.toUpperCase())));
}

function withLoopback(list: string | undefined): string {
  if (list === undefined || list === "") return loopback;
  return list.split(/[\s,]+/).includes(loopback) ? list : `${list},${loopback}`;
}

function isEditorAskpass(env: Record<string, string>, platform: NodeJS.Platform): boolean {
  const askpass = env["GIT_ASKPASS"];
  const editorHelper = env[`${editorPrefix}GIT_ASKPASS_MAIN`];
  if (askpass === undefined || editorHelper === undefined) return false;
  const paths = platform === "win32" ? win32 : posix;
  return samePath(paths.dirname(askpass), paths.dirname(editorHelper), platform);
}

async function isMissingFile(file: string): Promise<boolean> {
  if (!isFullyQualified(file)) return false;
  return stat(file).then(
    (stats) => !stats.isFile(),
    () => true,
  );
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function launchEnvironment(tool: Tool, options: RunOptions): Promise<Record<string, string>> {
  const shared = await childEnvironment();
  const base =
    options.asSession === true ? claudeEnvironment(shared) : toolEnvironment(tool, shared);
  for (const name of tool === "git" ? gitVariables : []) {
    const value = options.gitVariables?.[name];
    if (value !== undefined) base[name] = value;
  }
  const config = tool === "git" ? (options.gitConfig ?? []) : [];
  if (config.length > 0) base["GIT_CONFIG_COUNT"] = String(config.length);
  config.forEach(([key, value], index) => {
    base[`GIT_CONFIG_KEY_${String(index)}`] = key;
    base[`GIT_CONFIG_VALUE_${String(index)}`] = value;
  });
  return options.overlay === undefined ? base : applyOverlay(base, options.overlay);
}

export function withoutAppImage(
  env: Record<string, string>,
  launched: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): Record<string, string> {
  const mount = launched["APPDIR"] ?? "";
  if (platform !== "linux" || launched["APPIMAGE"] === undefined || !posix.isAbsolute(mount))
    return env;
  return Object.fromEntries(
    Object.entries(env).flatMap(([key, value]) => {
      if (!appImageLists.has(key)) return [[key, value]];
      const kept = value
        .split(":")
        .filter((entry) => !posix.isAbsolute(entry) || !isInsidePath(mount, entry, platform))
        .join(":");
      return kept === "" ? [] : [[key, kept]];
    }),
  );
}

export function toolEnvironment(tool: Tool, env: Record<string, string>): Record<string, string> {
  if (tool === "git") return { ...without(env, gitReplacedKeys), ...gitQuiet };
  if (tool === "gh") return { ...without(env, ghReplacedKeys), ...ghQuiet };
  if (tool === "vercel") {
    const kept = Object.entries(env).filter(
      ([key]) => !vercelPrefixes.some((prefix) => key.toUpperCase().startsWith(prefix)),
    );
    return { ...Object.fromEntries(kept), ...vercelQuiet };
  }
  return env;
}

export function claudeEnvironment(
  env: Record<string, string>,
  platform: NodeJS.Platform = process.platform,
): Record<string, string> {
  const nameOf = (key: string) => (platform === "win32" ? key.toUpperCase() : key);
  const kept = Object.fromEntries(
    Object.entries(env).filter(([key]) => {
      const name = nameOf(key);
      return !claudeHostKeys.has(name) && !name.startsWith(editorPrefix);
    }),
  );
  if (isEditorAskpass(env, platform)) delete kept["GIT_ASKPASS"];
  if (!proxyKeys.some((key) => (env[key] ?? "") !== "")) return kept;
  for (const key of noProxyKeys) kept[key] = withLoopback(env[key]);
  return kept;
}

export function parseToolOverride(
  variable: string,
  value: string | undefined,
): ResolvedCommand | undefined {
  if (value === undefined || value === "") return undefined;
  const parsed = overrideSchema.safeParse(parseJson(value));
  if (!parsed.success) {
    throw new Error(
      `${variable} must be a JSON array of strings, the executable then its leading arguments`,
    );
  }
  const [file, ...args] = parsed.data;
  return { file, args };
}

export async function resolveTool(
  tool: Tool,
  { lookAgain = false }: Pick<RunOptions, "lookAgain"> = {},
): Promise<ResolvedCommand | undefined> {
  const variable = toolOverrideVariables[tool];
  let override: ResolvedCommand | undefined;
  try {
    override =
      variable === undefined ? undefined : parseToolOverride(variable, process.env[variable]);
  } catch (error) {
    console.error(error instanceof Error ? error.message : `${tool} has a malformed override`);
    return undefined;
  }
  if (override !== undefined) return (await isMissingFile(override.file)) ? undefined : override;
  const file =
    (await findExecutable(tool, await userEnvironment())) ??
    (lookAgain ? await findExecutable(tool, await freshUserEnvironment()) : undefined);
  return file === undefined ? undefined : { file, args: [] };
}

export async function childEnvironment(): Promise<Record<string, string>> {
  const environment = await userEnvironment();
  const kept = Object.fromEntries(
    Object.entries(withoutAppImage(environment)).filter(
      ([key]) =>
        !key.startsWith("ELECTRON_") &&
        !appLaunchKeys.has(key) &&
        !workspaceKeys.has(process.platform === "win32" ? key.toUpperCase() : key),
    ),
  );
  const desktop = environment["ORIGINAL_XDG_CURRENT_DESKTOP"];
  if (desktop !== undefined) kept["XDG_CURRENT_DESKTOP"] = desktop;
  return kept;
}

export async function runTool(
  tool: Tool,
  args: readonly string[],
  options: RunOptions = {},
): Promise<ToolRun | undefined> {
  const command = await resolveTool(tool, options);
  if (command === undefined) return undefined;
  const env = await launchEnvironment(tool, options);
  return new Promise((resolve, reject) => {
    const launch = {
      env,
      cwd: options.cwd,
      shell: false,
      windowsHide: true,
      detached: process.platform !== "win32",
    };
    const child =
      options.input === undefined
        ? spawn(command.file, [...command.args, ...args], {
            ...launch,
            stdio: ["ignore", "pipe", "pipe"],
          })
        : spawn(command.file, [...command.args, ...args], {
            ...launch,
            stdio: ["pipe", "pipe", "pipe"],
          });
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(options.input);
    const exited = new Promise<void>((settle) =>
      child.once("exit", () => {
        settle();
      }),
    );
    const output = { stdout: "", stderr: "", size: 0 };
    let failure: ToolStopped | undefined;
    let isOver = false;
    let abandon: NodeJS.Timeout | undefined;
    const stop = (reason: ToolStopped) => {
      if (failure !== undefined || isOver) return;
      failure = reason;
      stopChild(child, exited);
      abandon = setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
        reject(new AbandonedRun(reason.message, exited));
      }, settleGraceMs);
    };
    const timer = setTimeout(() => {
      stop(new ToolStopped(`${tool} did not finish in time`, "time"));
    }, options.timeoutMs ?? 30_000);
    const abort = () => {
      stop(new ToolStopped(`${tool} was stopped`, "stopped"));
    };
    if (options.signal?.aborted === true) abort();
    else options.signal?.addEventListener("abort", abort, { once: true });
    const settle = () => {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", abort);
    };
    const collect = (stream: "stdout" | "stderr") => (chunk: string) => {
      output.size += Buffer.byteLength(
        chunk,
        stream === "stdout" && options.bytes === true ? "latin1" : "utf8",
      );
      if (output.size > (options.outputLimit ?? outputLimit)) {
        stop(new ToolStopped(`${tool} printed more than Satellite reads`, "output"));
      } else {
        output[stream] += chunk;
        options.onOutput?.(chunk, stream);
      }
    };
    child.stdout
      .setEncoding(options.bytes === true ? "latin1" : "utf8")
      .on("data", collect("stdout"));
    child.stderr.setEncoding("utf8").on("data", collect("stderr"));
    child.once("error", (error: NodeJS.ErrnoException) => {
      settle();
      if (error.code === "ENOENT") resolve(undefined);
      else reject(new Error(`${tool} did not start (${String(error.code)})`));
    });
    const answer = (code: number | null, signal: NodeJS.Signals | null) => {
      settle();
      clearTimeout(abandon);
      if (failure !== undefined) reject(failure);
      else if (code !== null)
        resolve({ exitCode: code, stdout: output.stdout, stderr: output.stderr });
      else reject(new Error(`${tool} did not finish (${String(signal)})`));
    };
    child.once("close", answer);
    child.once("exit", (code, signal) => {
      if (options.answersOnExit !== true || failure !== undefined) return;
      isOver = true;
      setTimeout(() => {
        setImmediate(() => {
          child.stdout.removeAllListeners("data");
          child.stderr.removeAllListeners("data");
          answer(code, signal);
        });
      }, lateOutputMs);
    });
  });
}

export async function askTool(
  tool: Tool,
  args: readonly string[],
  options: RunOptions & {
    readonly lines: readonly string[];
    readonly answers: (line: string) => boolean;
    readonly timeoutMs: number;
    readonly outputLimit: number;
  },
): Promise<string | undefined> {
  const command = await resolveTool(tool);
  if (command === undefined) return undefined;
  const env = await launchEnvironment(tool, options);
  return new Promise((resolve) => {
    const child = spawn(command.file, [...command.args, ...args], {
      env,
      cwd: options.cwd,
      shell: false,
      windowsHide: true,
      detached: process.platform !== "win32",
      stdio: ["pipe", "pipe", "pipe"],
    });
    const exited = new Promise<void>((settle) =>
      child.once("exit", () => {
        settle();
      }),
    );
    let pending = "";
    let size = 0;
    let done = false;
    const finish = (answer: string | undefined) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.stdin.end();
      stopChild(child, exited);
      if (child.pid === undefined) resolve(answer);
      else
        void exited.then(() => {
          resolve(answer);
        });
    };
    const timer = setTimeout(() => {
      finish(undefined);
    }, options.timeoutMs);
    const counted = (chunk: string) => {
      size += Buffer.byteLength(chunk, "utf8");
      if (size > options.outputLimit) finish(undefined);
      return !done;
    };
    child.stdin.on("error", () => undefined);
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      if (!counted(chunk)) return;
      const parts = `${pending}${chunk}`.split("\n");
      pending = parts.pop() ?? "";
      const answer = parts.find((line) => options.answers(line.trim()));
      if (answer !== undefined) finish(answer.trim());
    });
    child.stderr.setEncoding("utf8").on("data", counted);
    child.once("error", () => {
      finish(undefined);
    });
    child.once("close", () => {
      finish(undefined);
    });
    child.stdin.write(options.lines.map((line) => `${line}\n`).join(""));
  });
}
