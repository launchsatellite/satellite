import type { AgentState, GhState, ToolCheck, ToolState } from "../../shared/bridge-contract.ts";
import { stat } from "node:fs/promises";
import { installCommand } from "../platform/install-commands.ts";
import { runTool, type ResolvedCommand, type Tool } from "../platform/tools.ts";
import { parseGhAuthStatus, type GhSignIn } from "./gh-auth.ts";

const versionTimeoutMs = 20_000;
const authTimeoutMs = 10_000;
const versionLimit = 200;
const firstWithActive = [2, 40, 0];
const claudeMinimum = [2, 1, 78];
const codexMinimum = [0, 172, 0];
const vercelMinimum = [68, 10, 0];
const grokMinimum = [2, 0, 13];
export const claudeAnswerMs = 60_000;

let running: Promise<ToolCheck> | undefined;
let runningCodex: Promise<AgentState> | undefined;
let runningGrok: Promise<AgentState> | undefined;

function logFailure(error: unknown, fallback: string): void {
  console.error(error instanceof Error ? error.message : fallback);
}

async function versionOf(tool: Tool): Promise<ToolState> {
  try {
    const run = await runTool(tool, ["--version"], {
      timeoutMs: versionTimeoutMs,
      lookAgain: true,
    });
    if (run === undefined) return { state: "missing", fix: installCommand(tool) };
    const version = run.exitCode === 0 ? versionNumber(run.stdout.split(/\r?\n/, 1)[0] ?? "") : "";
    return version === "" ? { state: "broken" } : { state: "ready", version };
  } catch (error) {
    logFailure(error, `${tool} --version failed`);
    return { state: "broken" };
  }
}

async function signInOfGh(args: readonly string[]): Promise<GhSignIn> {
  try {
    const run = await runTool("gh", args, { timeoutMs: authTimeoutMs });
    return run === undefined ? { state: "failed" } : parseGhAuthStatus(run);
  } catch (error) {
    logFailure(error, "gh auth status failed");
    return { state: "failed" };
  }
}

async function checkGh(): Promise<GhState> {
  const version = await versionOf("gh");
  if (version.state !== "ready") return version;
  const signIn = await signInOfGh(authStatusArguments(version.version));
  if (signIn.state === "signed-in") {
    return { ...version, account: signIn.account, host: signIn.host };
  }
  if (signIn.state === "token-refused") return signIn;
  return { state: "signed-out", reason: signIn.state };
}

async function checkAgent(tool: Tool, minimum: readonly number[]): Promise<AgentState> {
  const version = await versionOf(tool);
  if (version.state !== "ready" || atLeast(version.version, minimum)) return version;
  return { state: "too-old", version: version.version, minimum: minimum.join(".") };
}

export function checkClaude(): Promise<AgentState> {
  return checkAgent("claude", claudeMinimum);
}

export function checkCodex(): Promise<AgentState> {
  return checkAgent("codex", codexMinimum);
}

export function checkGrok(): Promise<AgentState> {
  return checkAgent("grok", grokMinimum);
}

export function checkVercel(): Promise<AgentState> {
  return checkAgent("vercel", vercelMinimum);
}

async function fileKey(file: string): Promise<string | undefined> {
  try {
    const { size, mtimeMs } = await stat(file);
    return JSON.stringify([file, size, mtimeMs]);
  } catch {
    return undefined;
  }
}

function keptAnswer(check: () => Promise<AgentState>) {
  let answer: { key: string; at: number; state: Promise<AgentState> } | undefined;
  return async (command: ResolvedCommand): Promise<AgentState> => {
    const key = await fileKey(command.file);
    const now = performance.now();
    if (key !== undefined && answer?.key === key && now - answer.at < claudeAnswerMs) {
      return answer.state;
    }
    const state = check();
    if (key !== undefined) answer = { key, at: now, state };
    return state;
  };
}

export const launchableClaude = keptAnswer(checkClaude);
export const launchableCodex = keptAnswer(checkCodex);
export const launchableGrok = keptAnswer(checkGrok);

async function readTools(): Promise<ToolCheck> {
  const [git, gh, claude] = await Promise.all([versionOf("git"), checkGh(), checkClaude()]);
  return { git, gh, claude };
}

function atLeast(version: string, minimum: readonly number[]): boolean {
  const parts = version.split(".").map(Number);
  const index = minimum.findIndex((part, at) => (parts[at] ?? 0) !== part);
  return index === -1 || (parts[index] ?? 0) > (minimum[index] ?? 0);
}

export function authStatusArguments(ghVersion: string): string[] {
  return atLeast(ghVersion, firstWithActive) ? ["auth", "status", "--active"] : ["auth", "status"];
}

export function versionNumber(line: string): string {
  return (/\d+(?:\.\d+)+/.exec(line)?.[0] ?? "").slice(0, versionLimit);
}

export function checkCodexAlone(): Promise<AgentState> {
  runningCodex ??= checkCodex().finally(() => {
    runningCodex = undefined;
  });
  return runningCodex;
}

export function checkGrokAlone(): Promise<AgentState> {
  runningGrok ??= checkGrok().finally(() => {
    runningGrok = undefined;
  });
  return runningGrok;
}

export function checkTools(): Promise<ToolCheck> {
  running ??= readTools().finally(() => {
    running = undefined;
  });
  return running;
}
