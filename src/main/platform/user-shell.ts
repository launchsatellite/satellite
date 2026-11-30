import { userInfo } from "node:os";
import { posix, win32 } from "node:path";
import { isRunnableFile } from "./executable-search.ts";
import type { ResolvedCommand } from "./tools.ts";

const refusesLogins = new Set(["false", "nologin"]);

function accountShell(): string | null {
  try {
    return userInfo().shell;
  } catch {
    return null;
  }
}

export function shellCandidates(
  platform: NodeJS.Platform,
  env: Record<string, string | undefined>,
  account: string | null,
): ResolvedCommand[] {
  if (platform === "win32") {
    const programs = env["ProgramFiles"] ?? "C:\\Program Files";
    const system = env["SystemRoot"] ?? "C:\\Windows";
    return [
      win32.join(programs, "PowerShell", "7", "pwsh.exe"),
      win32.join(system, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
    ]
      .filter((file) => win32.isAbsolute(file))
      .map((file) => ({ file, args: ["-NoLogo"] }));
  }
  return [env["SHELL"], account, "/bin/sh"]
    .filter((file) => typeof file === "string")
    .filter((file) => posix.isAbsolute(file) && !refusesLogins.has(posix.basename(file)))
    .map((file) => ({ file, args: platform === "darwin" ? ["-l"] : [] }));
}

export async function userShell(): Promise<ResolvedCommand | undefined> {
  for (const candidate of shellCandidates(process.platform, process.env, accountShell())) {
    if (await isRunnableFile(candidate.file)) return candidate;
  }
  return undefined;
}
