import { realpath } from "node:fs/promises";
import { findExecutable, isRunnableFile } from "./executable-search.ts";
import { isSafeFileName } from "./file-system.ts";
import { isFullyQualified, isNetworkPath, pathsOf } from "./paths.ts";
import { freshUserEnvironment, userEnvironment } from "./user-environment.ts";

const shells =
  "sh ash bash dash rbash zsh ksh mksh csh tcsh fish nu elvish xonsh yash cmd command powershell pwsh wsl";
const wrappers =
  "env busybox toybox nice nohup setsid timeout xargs sudo doas su ssh builtin eval fc caffeinate stdbuf time ionice chrt taskset watch script parallel flock tmux screen unbuffer hyperfine nix-shell awk gawk mawk nawk original-awk";
const runners = new Set(`${shells} ${wrappers}`.split(" "));
const interpreters = new Set(
  "python pythonw py pyw pypy node nodejs deno bun tsx perl ruby php lua luajit osascript tclsh expect wscript cscript".split(
    " ",
  ),
);
const codeFlags = new Set("-c -e -r --call --command --eval --exec -command /c /k".split(" "));
const build = /[-.]?(?:\d.*|dbg)$/;
const windowsProgram = /\.(?:exe|com)$/i;
const nameOrPath = "Start the command with a program's name or its full path.";
const networkPath = "Satellite doesn't run a program from a network path.";
const batchFile =
  "On Windows Satellite runs only .exe and .com programs, since a batch file needs a shell.";

export function isProgramName(program: string, platform: NodeJS.Platform): boolean {
  return !(platform === "win32" ? /[\\/:]/ : /\//).test(program);
}

export function programProblem(
  program: string,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  if (isNetworkPath(program, platform)) return networkPath;
  const named = isProgramName(program, platform);
  if (!named && !isFullyQualified(program, platform)) return nameOrPath;
  if (platform !== "win32") return named && !isSafeFileName(program) ? nameOrPath : undefined;
  const parts = named ? [program] : program.slice(3).split(/[\\/]/);
  if (!parts.every((part) => isSafeFileName(part, platform))) return nameOrPath;
  if (windowsProgram.test(program)) return undefined;
  return named && !program.includes(".") ? undefined : batchFile;
}

export async function findProgram(program: string): Promise<string | undefined> {
  if (programProblem(program) !== undefined) return undefined;
  if (!isProgramName(program, process.platform)) {
    return (await isRunnableFile(program)) ? program : undefined;
  }
  return (
    (await findExecutable(program, await userEnvironment())) ??
    findExecutable(program, await freshUserEnvironment())
  );
}

export function nameInCopy(program: string, platform: NodeJS.Platform = process.platform): string {
  const name = pathsOf(platform).basename(program);
  return platform === "win32" ? name.toLowerCase().replace(/\.(?:exe|com)$/, "") : name;
}

function programName(program: string, platform: NodeJS.Platform): string {
  const name = pathsOf(platform).basename(program).toLowerCase();
  return name.replace(windowsProgram, "").replace(build, "");
}

async function programNames(word: string, platform: NodeJS.Platform): Promise<string[]> {
  const local = isFullyQualified(word, platform) && !isNetworkPath(word, platform);
  const real = local ? await realpath(word).catch(() => word) : word;
  return [word, real].map((path) => programName(path, platform));
}

export async function runsOtherPrograms(
  program: string,
  platform: NodeJS.Platform = process.platform,
): Promise<boolean> {
  return (await programNames(program, platform)).some((name) => runners.has(name));
}

export async function wordThatRunsRequest(
  command: readonly string[],
  placeholder: string,
  platform: NodeJS.Platform = process.platform,
): Promise<string | undefined> {
  const before = command[command.indexOf(placeholder) - 1] ?? "";
  if (codeFlags.has(before.toLowerCase())) return before;
  for (const [index, word] of command.entries()) {
    const names = await programNames(word, platform);
    if (names.some((name) => runners.has(name))) return word;
    const script = command[index + 1] ?? "";
    const named = isFullyQualified(script, platform) && !isNetworkPath(script, platform);
    if (!named && names.some((name) => interpreters.has(name))) return word;
  }
  return undefined;
}
