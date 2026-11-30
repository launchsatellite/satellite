import { realpath } from "node:fs/promises";
import { findExecutable, isRunnableFile } from "./executable-search.ts";
import { isSafeFileName } from "./file-system.ts";
import { isFullyQualified, isNetworkPath, pathsOf } from "./paths.ts";
import { userEnvironment } from "./user-environment.ts";

const runners = new Set(
  "sh ash bash dash rbash zsh ksh mksh csh tcsh fish nu elvish xonsh cmd powershell pwsh wsl env busybox toybox nice nohup setsid timeout xargs sudo doas su ssh".split(
    " ",
  ),
);
const interpreters = new Set(
  "python pythonw pypy node nodejs deno bun perl ruby php lua luajit osascript awk gawk mawk nawk tclsh expect wscript cscript".split(
    " ",
  ),
);
const version = /[-.\d]+$/;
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

function programName(program: string, platform: NodeJS.Platform): string {
  const name = pathsOf(platform).basename(program).toLowerCase();
  return name.replace(windowsProgram, "").replace(version, "");
}

export async function mayRunRequest(
  [program = "", ...args]: readonly string[],
  placeholder: string,
  platform: NodeJS.Platform = process.platform,
): Promise<boolean> {
  const real = await realpath(program).catch(() => program);
  const names = [program, real].map((path) => programName(path, platform));
  const [first = ""] = args;
  const readsCode =
    first === placeholder || first === "eval" || (first.startsWith("-") && first !== "-m");
  return (
    names.some((name) => runners.has(name)) ||
    args.some((arg) => runners.has(programName(arg, platform))) ||
    (readsCode && names.some((name) => interpreters.has(name)))
  );
}
