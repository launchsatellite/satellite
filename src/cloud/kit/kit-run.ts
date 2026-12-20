import { spawn } from "node:child_process";
import { open } from "node:fs/promises";
import type { CopyVariable } from "../../shared/cloud-choices.ts";

export interface RunResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

const outputLimit = 1024 * 1024;
const drainMs = 250;

function endGroup(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    return;
  }
}

export function run(
  command: string,
  args: readonly string[],
  options: { folder?: string; timeoutMs?: number } = {},
): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: options.folder,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const output = { stdout: "", stderr: "" };
    const collect = (stream: "stdout" | "stderr") => (text: string) => {
      output[stream] = (output[stream] + text).slice(0, outputLimit);
    };
    const timer = setTimeout(() => {
      endGroup(child.pid);
    }, options.timeoutMs ?? 10_000);
    const settle = (exitCode: number) => {
      clearTimeout(timer);
      child.stdout.destroy();
      child.stderr.destroy();
      resolve({ exitCode, ...output });
    };
    child.stdout.setEncoding("utf8").on("data", collect("stdout"));
    child.stderr.setEncoding("utf8").on("data", collect("stderr"));
    child.once("error", () => {
      settle(127);
    });
    child.once("close", (code) => {
      settle(code ?? 1);
    });
    child.once("exit", (code) => {
      setTimeout(settle, drainMs, code ?? 1);
    });
  });
}

export async function runIntoLog(
  command: string,
  args: readonly string[],
  options: {
    folder: string;
    timeoutMs: number;
    log: string;
    variables: readonly CopyVariable[];
  },
): Promise<number> {
  const log = await open(options.log, "w", 0o600);
  try {
    return await new Promise((resolve) => {
      const child = spawn(command, args, {
        cwd: options.folder,
        env: {
          ...process.env,
          ...Object.fromEntries(options.variables.map(({ name, value }) => [name, value])),
        },
        detached: true,
        stdio: ["ignore", log.fd, log.fd],
      });
      const timer = setTimeout(() => {
        endGroup(child.pid);
      }, options.timeoutMs);
      const settle = (exitCode: number) => {
        clearTimeout(timer);
        resolve(exitCode);
      };
      child.once("error", () => {
        settle(127);
      });
      child.once("exit", (code) => {
        settle(code ?? 1);
      });
    });
  } finally {
    await log.close();
  }
}
