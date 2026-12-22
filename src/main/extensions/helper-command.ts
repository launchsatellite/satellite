import type { Manifest } from "../../shared/extensions/manifest.ts";
import { isRunnableFile } from "../platform/executable-search.ts";
import { isFullyQualified, isNetworkPath, resolveInside } from "../platform/paths.ts";
import {
  findProgram,
  isProgramName,
  programProblem,
  runsOtherPrograms,
} from "../platform/saved-program.ts";

export type HelperResolved =
  { ok: true; file: string; args: string[] } | { ok: false; problem: string };

const ownFolderOnly = "A helper runs a program inside its extension's folder or one found by name.";
const notRunnable =
  "The program this helper runs isn't marked as executable, so it can't start. Its author fixes that in the files.";
const runnerRefused =
  "A helper can't run a shell or a program that starts others, so Satellite keeps it off.";

async function insideFolder(
  folder: string,
  command: string,
  platform: NodeJS.Platform,
): Promise<string | undefined> {
  if (isFullyQualified(command, platform) || isNetworkPath(command, platform)) return undefined;
  if (/^[a-z]:/i.test(command)) return undefined;
  const file = await resolveInside(folder, command);
  if (file === undefined || programProblem(file, platform) !== undefined) return undefined;
  return file;
}

export function declaredHelper(
  manifest: Manifest,
  platform: NodeJS.Platform = process.platform,
): string[] | undefined {
  const { helper } = manifest;
  if (helper === undefined) return undefined;
  const chosen =
    "command" in helper
      ? helper
      : platform === "darwin" || platform === "win32" || platform === "linux"
        ? helper[platform]
        : undefined;
  return chosen === undefined ? undefined : [chosen.command, ...chosen.args];
}

export async function resolveHelper(
  folder: string,
  [command = "", ...args]: readonly string[],
  platform: NodeJS.Platform = process.platform,
): Promise<HelperResolved> {
  const file = isProgramName(command, platform)
    ? await findProgram(command)
    : await insideFolder(folder, command, platform);
  if (file === undefined) {
    const named =
      isProgramName(command, platform) && programProblem(command, platform) === undefined;
    return {
      ok: false,
      problem: named ? "Satellite can't find the program this helper runs." : ownFolderOnly,
    };
  }
  if (!(await isRunnableFile(file))) return { ok: false, problem: notRunnable };
  if ((await runsOtherPrograms(command, platform)) || (await runsOtherPrograms(file, platform))) {
    return { ok: false, problem: runnerRefused };
  }
  return { ok: true, file, args: [...args] };
}
