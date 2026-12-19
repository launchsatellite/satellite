import { spawn } from "node:child_process";

export interface RunResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

const outputLimit = 1024 * 1024;

export function run(
  command: string,
  args: readonly string[],
  options: { folder?: string; timeoutMs?: number; input?: string } = {},
): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: options.folder,
      timeout: options.timeoutMs ?? 10_000,
      killSignal: "SIGKILL",
      stdio: ["pipe", "pipe", "pipe"],
    });
    const output = { stdout: "", stderr: "" };
    const collect = (stream: "stdout" | "stderr") => (text: string) => {
      output[stream] = (output[stream] + text).slice(0, outputLimit);
    };
    child.stdin.on("error", () => undefined);
    child.stdin.end(options.input ?? "");
    child.stdout.setEncoding("utf8").on("data", collect("stdout"));
    child.stderr.setEncoding("utf8").on("data", collect("stderr"));
    child.once("error", () => {
      resolve({ exitCode: 127, ...output });
    });
    child.once("close", (code) => {
      resolve({ exitCode: code ?? 1, ...output });
    });
  });
}
