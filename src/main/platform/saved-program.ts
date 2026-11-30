import { findExecutable, isRunnableFile } from "./executable-search.ts";
import { isSafeFileName } from "./file-system.ts";
import { isFullyQualified, isNetworkPath, pathsOf } from "./paths.ts";
import { userEnvironment } from "./user-environment.ts";

const shells = new Set(
  "sh bash dash zsh ksh csh tcsh fish nu cmd command powershell pwsh wsl".split(" "),
);
const windowsProgram = /\.(?:exe|com)$/i;
const nameOrPath = "Start the command with a program's name or its full path.";
const networkPath = "Satellite doesn't run a program from a network path.";
const batchFile =
  "On Windows Satellite runs only .exe and .com programs, since a batch file needs a shell.";

function isName(program: string, platform: NodeJS.Platform): boolean {
  return !(platform === "win32" ? /[\\/:]/ : /\//).test(program);
}

export function programProblem(
  program: string,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  if (isNetworkPath(program, platform)) return networkPath;
  const named = isName(program, platform);
  if (!named && !isFullyQualified(program, platform)) return nameOrPath;
  if (platform !== "win32") return named && !isSafeFileName(program) ? nameOrPath : undefined;
  const parts = named ? [program] : program.slice(3).split(/[\\/]/);
  if (!parts.every((part) => isSafeFileName(part, platform))) return nameOrPath;
  if (windowsProgram.test(program)) return undefined;
  return named && !program.includes(".") ? undefined : batchFile;
}

export async function findProgram(program: string): Promise<string | undefined> {
  if (programProblem(program) !== undefined) return undefined;
  if (!isName(program, process.platform)) {
    return (await isRunnableFile(program)) ? program : undefined;
  }
  const name = process.platform === "win32" ? program.replace(windowsProgram, "") : program;
  return findExecutable(name, await userEnvironment());
}

export function isShell(program: string, platform: NodeJS.Platform = process.platform): boolean {
  const name = pathsOf(platform).basename(program).toLowerCase();
  return shells.has(name.replace(windowsProgram, ""));
}
