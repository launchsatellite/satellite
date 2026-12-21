import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CloudRefusal, type CloudSend } from "../../cloud/cloud-client.ts";
import { runTool, type RunOptions, type ToolRun } from "../platform/tools.ts";

export interface VercelRuns {
  run(args: readonly string[], options?: RunOptions): Promise<ToolRun | undefined>;
  withAccount(args: readonly string[]): string[];
  sender(team: string | null): CloudSend;
}
export interface Vercel extends VercelRuns {
  whoami(signal: AbortSignal): Promise<ToolRun | undefined>;
  wasConnected(): boolean;
  keepConnected(isConnected: boolean): Promise<void>;
}

const answerMs = 30_000;
const refusedStatus = /\((\d{3})\)\s*$/;
const reasonChars = 300;
const loginChars = 2000;
const startsLogin = /No existing credentials found|Starting login flow|vercel\.com\/oauth\/device/;

function refusal(output: string): CloudRefusal {
  const line = output.trim().split(/\r?\n/).at(-1) ?? "";
  const status = Number(refusedStatus.exec(line)?.[1] ?? 0);
  const reason = line.replace(/^Error: /, "").replace(refusedStatus, "");
  return new CloudRefusal(status, reason.trim().slice(0, reasonChars) || "Vercel didn't answer.");
}

function signedOut(): CloudRefusal {
  return new CloudRefusal(401, "Vercel is signed out.");
}

export function createVercel(home: string, runner: typeof runTool = runTool): Vercel {
  const folder = join(home, "vercel");
  const withAccount = (args: readonly string[]) => ["--global-config", folder, ...args];
  const connected = join(folder, "satellite-connected");
  const run: Vercel["run"] = async (args, options) => {
    await mkdir(folder, { recursive: true, mode: 0o700 });
    return runner("vercel", withAccount(args), options);
  };
  const runSignedIn = async (
    args: readonly string[],
    { signal, ...options }: RunOptions,
  ): Promise<ToolRun | undefined> => {
    const login = new AbortController();
    let printed = "";
    const answer = await run(args, {
      ...options,
      signal: AbortSignal.any([login.signal, ...(signal === undefined ? [] : [signal])]),
      onOutput: (text, stream) => {
        if (stream === "stdout" || printed.length > loginChars) return;
        printed += text;
        if (startsLogin.test(printed)) login.abort();
      },
    }).catch((error: unknown) => {
      throw login.signal.aborted ? signedOut() : error;
    });
    if (login.signal.aborted) throw signedOut();
    return answer;
  };
  return {
    run,
    withAccount,
    whoami: (signal) =>
      runSignedIn(["whoami", "--format", "json"], { timeoutMs: answerMs, signal }),
    wasConnected: () => existsSync(connected),
    keepConnected: async (isConnected) => {
      if (!isConnected) {
        await rm(connected, { force: true });
        return;
      }
      await mkdir(folder, { recursive: true, mode: 0o700 });
      await writeFile(connected, "", { mode: 0o600 });
    },
    sender:
      (team) =>
      async ({ method, path, query = {}, body, timeoutMs = answerMs, signal }) => {
        const answer = await runSignedIn(
          [
            "api",
            path,
            "--method",
            method,
            "--raw",
            ...(team === null ? [] : ["--scope", team]),
            ...Object.entries(query).flatMap(([key, value]) => ["--query", `${key}=${value}`]),
            ...(method === "DELETE" ? ["--dangerously-skip-permissions"] : []),
            ...(body === undefined ? [] : ["--input", "-"]),
          ],
          {
            timeoutMs,
            ...(body === undefined ? {} : { input: JSON.stringify(body) }),
            ...(signal === undefined ? {} : { signal }),
          },
        );
        if (answer === undefined) throw new CloudRefusal(0, "Vercel's command isn't installed.");
        if (answer.exitCode !== 0) throw refusal(answer.stderr);
        return answer.stdout;
      },
  };
}
