import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { posix, win32 } from "node:path";

function windowsPathValue(env: Record<string, string | undefined>): string | undefined {
  const key = Object.keys(env).find((name) => name.toLowerCase() === "path");
  return key === undefined ? undefined : env[key];
}

function searchFolders(searchPath: string, windows: boolean): string[] {
  if (!windows) return searchPath.split(":").filter((folder) => posix.isAbsolute(folder));
  return searchPath
    .split(";")
    .map((folder) => folder.replace(/^"(.*)"$/, "$1"))
    .filter((folder) => /^(?:[a-zA-Z]:[\\/]|\\\\)/.test(folder));
}

export async function isRunnableFile(path: string): Promise<boolean> {
  try {
    if (!(await stat(path)).isFile()) return false;
    await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function executableCandidates(
  name: string,
  platform: NodeJS.Platform,
  env: Record<string, string | undefined>,
): string[] {
  const windows = platform === "win32";
  const paths = windows ? win32 : posix;
  const searchPath = (windows ? windowsPathValue(env) : env["PATH"]) ?? "";
  const bare = windows && !/\.(?:exe|com)$/i.test(name);
  const fileNames = bare ? [`${name}.exe`, `${name}.com`] : [name];
  return searchFolders(searchPath, windows).flatMap((folder) =>
    fileNames.map((fileName) => paths.join(folder, fileName)),
  );
}

export function packagedVercel(
  env: Record<string, string | undefined>,
  arch: string = process.arch,
): string[] {
  const nested = ["node_modules", "vercel", "node_modules", "@vercel"];
  const arches = new Set([arch, "x64", "arm64"]);
  return searchFolders(windowsPathValue(env) ?? "", true).flatMap((folder) =>
    [...arches].map((one) =>
      win32.join(folder, ...nested, `vc-native-win32-${one}`, "bin", "vercel.exe"),
    ),
  );
}

export async function findExecutable(
  name: string,
  env: Record<string, string | undefined>,
): Promise<string | undefined> {
  const packaged = process.platform === "win32" && name === "vercel" ? packagedVercel(env) : [];
  for (const candidate of [...executableCandidates(name, process.platform, env), ...packaged]) {
    if (await isRunnableFile(candidate)) return candidate;
  }
  return undefined;
}
