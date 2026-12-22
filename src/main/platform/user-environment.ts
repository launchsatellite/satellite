import { execFile } from "node:child_process";
import { homedir, userInfo } from "node:os";
import { setTimeout } from "node:timers/promises";
import { windowsPowerShell } from "./process-table.ts";

type Environment = Record<string, string>;

const marker = "__SATELLITE_ENV__";
const droppedKeys = new Set(["PWD", "OLDPWD", "SHLVL", "_"]);
const launchWaitMs = 5000;
const readLimitMs = 15_000;
const registryPathScript =
  "$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);[Console]::Write((@('Machine','User')|ForEach-Object{[Environment]::GetEnvironmentVariable('Path',$_)}) -join ';')";

export function environmentName(key: string, platform: NodeJS.Platform = process.platform): string {
  return platform === "win32" ? key.toUpperCase() : key;
}

let known: Environment | undefined;
let launchRead: Promise<void> | undefined;
let reading: Promise<void> | undefined;

function definedEntries(env: Record<string, string | undefined>): Environment {
  const entries: Environment = {};
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined) entries[key] = value;
  }
  return entries;
}

function loginShell(): string {
  const fromEnvironment = process.env["SHELL"];
  if (fromEnvironment !== undefined && fromEnvironment !== "") return fromEnvironment;
  try {
    return userInfo().shell ?? "/bin/sh";
  } catch {
    return "/bin/sh";
  }
}

function readLoginShell(): Promise<Environment | undefined> {
  return new Promise((resolve) => {
    const shell = execFile(
      loginShell(),
      ["-i", "-l", "-c", `printf ${marker}; command env -0; printf ${marker}`],
      {
        cwd: homedir(),
        encoding: "utf8",
        timeout: readLimitMs,
        killSignal: "SIGKILL",
        maxBuffer: 1024 * 1024,
      },
      (_error, stdout) => {
        const parsed = parseEnvironmentBlock(stdout);
        resolve(parsed === undefined ? undefined : { ...definedEntries(process.env), ...parsed });
      },
    );
    shell.stdin?.end();
  });
}

function readWindowsRegistry(): Promise<Environment | undefined> {
  return new Promise((resolve) => {
    execFile(
      windowsPowerShell(),
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", registryPathScript],
      { encoding: "utf8", timeout: readLimitMs, windowsHide: true },
      (error, stdout) => {
        resolve(
          error === null ? withPathEntries(definedEntries(process.env), stdout.trim()) : undefined,
        );
      },
    );
  });
}

function readAgain(): Promise<void> {
  reading ??= (process.platform === "win32" ? readWindowsRegistry() : readLoginShell())
    .then((read) => {
      if (read !== undefined) known = read;
      else console.error("Satellite couldn't read your shell's environment and keeps what it has.");
    })
    .finally(() => {
      reading = undefined;
    });
  return reading;
}

export function withPathEntries(env: Environment, searchPath: string): Environment {
  const key = Object.keys(env).find((name) => name.toUpperCase() === "PATH") ?? "Path";
  const entries = (env[key] ?? "").split(";").filter((entry) => entry !== "");
  const seen = new Set(entries.map((entry) => entry.toLowerCase()));
  const added = searchPath
    .split(";")
    .filter((entry) => entry !== "" && !seen.has(entry.toLowerCase()));
  return { ...env, [key]: [...entries, ...added].join(";") };
}

export function parseEnvironmentBlock(output: string): Environment | undefined {
  const start = output.indexOf(marker);
  const end = output.lastIndexOf(marker);
  if (start === -1 || end <= start) return undefined;
  const environment: Environment = {};
  for (const entry of output.slice(start + marker.length, end).split("\0")) {
    const separator = entry.indexOf("=");
    if (separator <= 0) continue;
    const key = entry.slice(0, separator);
    if (!droppedKeys.has(key)) environment[key] = entry.slice(separator + 1);
  }
  return environment;
}

export async function userEnvironment(): Promise<Environment> {
  if (known === undefined && process.platform !== "win32") {
    launchRead ??= Promise.race([readAgain(), setTimeout(launchWaitMs, undefined, { ref: false })]);
    await launchRead;
  }
  return known ?? definedEntries(process.env);
}

export async function freshUserEnvironment(): Promise<Environment> {
  await readAgain();
  return userEnvironment();
}
