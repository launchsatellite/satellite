import { constants } from "node:fs";
import { chmod, lstat, realpath, type FileHandle } from "node:fs/promises";
import { reservedWorkspaceNames } from "../../shared/workspace-name.ts";
import { samePath } from "./paths.ts";

export interface FolderIdentity {
  dev: bigint;
  ino: bigint;
}

export interface BornFolder extends FolderIdentity {
  born: bigint;
}

const windowsPathLimit = 150;
const superscriptDevices = /^(?:com|lpt)[\u00b9\u00b2\u00b3]$/;
const consoleDevices = new Set(["conin$", "conout$", "clock$"]);
const windowsShortName = /~\d/;

export const noFollow = "O_NOFOLLOW" in constants ? constants.O_NOFOLLOW : 0;
export const nonBlocking = "O_NONBLOCK" in constants ? constants.O_NONBLOCK : 0;
export const noTerminal = "O_NOCTTY" in constants ? constants.O_NOCTTY : 0;

export async function readUpTo(handle: FileHandle, limit: number): Promise<Buffer> {
  const buffer = Buffer.alloc(limit + 1);
  let filled = 0;
  while (filled < buffer.length) {
    const { bytesRead } = await handle.read(buffer, filled, buffer.length - filled, filled);
    if (bytesRead === 0) break;
    filled += bytesRead;
  }
  return buffer.subarray(0, filled);
}

export function errorCode(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : undefined;
}

export function isMissing(error: unknown): boolean {
  return errorCode(error) === "ENOENT";
}

export async function folderIdentity(path: string): Promise<FolderIdentity | undefined> {
  try {
    const entry = await lstat(path, { bigint: true });
    return entry.isDirectory() ? { dev: entry.dev, ino: entry.ino } : undefined;
  } catch {
    return undefined;
  }
}

export function sameIdentity(a: FolderIdentity | undefined, b: FolderIdentity): boolean {
  return a?.dev === b.dev && a.ino === b.ino;
}

export async function bornFolder(path: string): Promise<BornFolder | undefined> {
  const entry = await lstat(path, { bigint: true }).catch(() => undefined);
  return entry?.isDirectory() === true
    ? { dev: entry.dev, ino: entry.ino, born: entry.birthtimeNs }
    : undefined;
}

export function sameBornFolder(now: BornFolder | undefined, before: BornFolder): boolean {
  return sameIdentity(now, before) && now?.born === before.born;
}

export function isSafeFileName(name: string, platform: NodeJS.Platform = process.platform) {
  if (name === "" || name === "." || name === "..") return false;
  if (name.includes("\\") || name.includes("\0")) return false;
  if (platform !== "win32") return true;
  const stem = (name.split(".")[0] ?? "").replace(/ +$/, "").toLowerCase();
  if (reservedWorkspaceNames.has(stem) || consoleDevices.has(stem)) return false;
  if (superscriptDevices.test(stem)) return false;
  return !name.includes(":") && !/[. ]$/.test(name);
}

export function isShortName(name: string, platform: NodeJS.Platform = process.platform) {
  return platform === "win32" && windowsShortName.test(name);
}

export async function restrictToUser(folder: string): Promise<void> {
  if (process.platform !== "win32") await chmod(folder, 0o700);
}

export async function restrictFileToUser(file: string): Promise<void> {
  if (process.platform !== "win32") await chmod(file, 0o600);
}

export function isTooLongForCheckouts(
  path: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  return platform === "win32" && path.length > windowsPathLimit;
}

export async function isLinkedFolder(path: string): Promise<boolean> {
  return process.platform === "win32" && !samePath(await realpath(path), path);
}
