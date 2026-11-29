import { constants, type BigIntStats } from "node:fs";
import { lstat, open, readlink, type FileHandle } from "node:fs/promises";
import { join, posix, win32 } from "node:path";
import { changesLimits } from "../../shared/bridge-contract.ts";
import {
  isMissing,
  isSafeFileName,
  isShortName,
  noFollow,
  nonBlocking,
  noTerminal,
} from "../platform/file-system.ts";
import { isInsidePath, realpathOrUndefined, samePath } from "../platform/paths.ts";
import { gitReadMs, storedObjects, readGit, type GitStop } from "../workspaces/git-command.ts";

export type SideRead =
  | { kind: "text"; text: string }
  | { kind: "binary" }
  | { kind: "large" }
  | { kind: "changing" }
  | { kind: "hung" }
  | { kind: "gone" }
  | { kind: "not-local" }
  | { kind: "unreadable" }
  | { kind: "not-utf8" }
  | { kind: "refused" };
type FolderKind = "plain" | "missing" | "other";
interface ReadBounds {
  probe: number;
  limitFor: (head: Uint8Array) => number;
}

export const oidPattern = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

const readFlags = constants.O_RDONLY | noFollow | nonBlocking | noTerminal;
const drivePrefix = /^[A-Za-z]:/;
const ignorableInNames = /[\u200c-\u200f\u202a-\u202e\u206a-\u206f\ufeff]/g;
const allZeros = /^0+$/;
const sizeOutput = /^(\d{1,16})\n$/;
const eolEntry = /^i\/(\S*)\s+w\/(\S*)\s+attr\/(.*?)\s*\t/;
const autocrlfOn = /^(?:true|yes|on|1|input)$/i;
const convertedOnDisk = new Set(["crlf", "mixed"]);
const gone: SideRead = { kind: "gone" };
const refused: SideRead = { kind: "refused" };
const large: SideRead = { kind: "large" };
const binary: SideRead = { kind: "binary" };
const changing: SideRead = { kind: "changing" };
const hung: SideRead = { kind: "hung" };
const notLocal: SideRead = { kind: "not-local" };
const unreadable: SideRead = { kind: "unreadable" };
const notUtf8: SideRead = { kind: "not-utf8" };
const utf8 = new TextDecoder("utf-8", { ignoreBOM: true, fatal: true });
export const rootsWithStuckReads = new Map<string, number>();
let protectedHome: string | undefined;
const objectLengths = new Map<string, number>();
const objectFormatLengths = new Map([
  ["sha1\n", 40],
  ["sha256\n", 64],
]);

function isChangeSegment(segment: string, platform: NodeJS.Platform): boolean {
  if (!isSafeFileName(segment, platform)) return false;
  if (segment.replace(ignorableInNames, "").toLowerCase() === ".git") return false;
  return !isShortName(segment, platform);
}

export function sameFolder(a: string, b: string): boolean {
  return samePath(a, b);
}

function sameVersion(a: BigIntStats, b: BigIntStats): boolean {
  return (
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.size === b.size &&
    a.mtimeNs === b.mtimeNs &&
    a.ctimeNs === b.ctimeNs
  );
}

export function decodedText(bytes: Uint8Array): SideRead {
  if (looksBinary(bytes)) return binary;
  let text: string;
  try {
    text = utf8.decode(bytes);
  } catch {
    return notUtf8;
  }
  return lineCount(text) > changesLimits.sideLines ? large : { kind: "text", text };
}

async function folderPathKind(realRoot: string, parent: string): Promise<FolderKind> {
  if (parent === ".") return "plain";
  let folder = "";
  for (const segment of parent.split("/")) {
    folder = folder === "" ? segment : `${folder}/${segment}`;
    const kind = await lstat(join(realRoot, folder)).then(
      (entry) => (entry.isDirectory() ? "plain" : "other"),
      (error: unknown) => (isMissing(error) ? "missing" : "other"),
    );
    if (kind !== "plain") return kind;
  }
  return "plain";
}

export function protectHome(home: string | undefined): void {
  protectedHome = home;
}

async function isSatelliteState(realRoot: string, folder: string): Promise<boolean> {
  if (protectedHome === undefined) return false;
  const realHome = await realpathOrUndefined(protectedHome);
  return (
    realHome !== undefined && isInsidePath(realHome, folder) && !isInsidePath(realHome, realRoot)
  );
}

export async function confinedFolder(root: string, parent: string): Promise<string | SideRead> {
  const realRoot = await realpathOrUndefined(root);
  if (realRoot === undefined) return gone;
  const kind = await folderPathKind(realRoot, parent);
  if (kind !== "plain") return kind === "missing" ? gone : refused;
  const expected = join(realRoot, parent);
  const realParent = await realpathOrUndefined(expected);
  if (realParent === undefined) return gone;
  if (!sameFolder(realParent, expected) || (await isSatelliteState(realRoot, realParent))) {
    return refused;
  }
  return realParent;
}

export async function linkSide(file: string): Promise<SideRead> {
  const target = await readlink(file, "buffer");
  return target.length > changesLimits.linkChars ? large : decodedText(target);
}

async function fill(
  handle: FileHandle,
  buffer: Uint8Array,
  from: number,
  to: number,
): Promise<number> {
  let filled = from;
  while (filled < to) {
    const { bytesRead } = await handle.read(buffer, filled, to - filled, filled);
    if (bytesRead === 0) break;
    filled += bytesRead;
  }
  return filled;
}

export async function openedBytes(
  file: string,
  entry: BigIntStats,
  bounds?: ReadBounds,
): Promise<Uint8Array | SideRead> {
  const handle = await open(file, readFlags);
  try {
    const opened = await handle.stat({ bigint: true });
    if (!opened.isFile() || !sameVersion(opened, entry)) return changing;
    const size = Number(entry.size);
    const buffer = new Uint8Array(size + 1);
    let filled = 0;
    if (bounds !== undefined) {
      filled = await fill(handle, buffer, 0, Math.min(buffer.length, bounds.probe));
      if (size > bounds.limitFor(buffer.subarray(0, filled))) return large;
    }
    filled = await fill(handle, buffer, filled, buffer.length);
    const after = await handle.stat({ bigint: true });
    if (filled !== size || !sameVersion(after, entry)) return changing;
    return buffer.subarray(0, size);
  } finally {
    await handle.close();
  }
}

async function openedSide(file: string, entry: BigIntStats): Promise<SideRead> {
  const read = await openedBytes(file, entry);
  return read instanceof Uint8Array ? decodedText(read) : read;
}

export async function withinTime<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<undefined>((settle) => {
    timer = setTimeout(() => {
      settle(undefined);
    }, ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

async function confinedSide(root: string, path: string, bytes: number): Promise<SideRead> {
  const parent = posix.dirname(path);
  const folder = await confinedFolder(root, parent);
  if (typeof folder !== "string") return folder;
  const file = join(folder, posix.basename(path));
  const entry = await lstat(file, { bigint: true });
  if (entry.isSymbolicLink()) return linkSide(file);
  if (!entry.isFile()) return binary;
  if (entry.size > BigInt(bytes)) return large;
  const read = await openedSide(file, entry);
  const recheck = await confinedFolder(root, parent);
  if (typeof recheck !== "string") return recheck;
  return sameFolder(recheck, folder) ? read : refused;
}

export const refusedStamp = "refused";

export function stampOf(entry: BigIntStats): string {
  return `${String(entry.size)}:${String(entry.mtimeNs)}:${String(entry.ctimeNs)}`;
}

async function fileStamp(realRoot: string | undefined, path: string): Promise<string> {
  if (!isChangePath(path)) return refusedStamp;
  if (realRoot === undefined) return "gone";
  const parent = posix.dirname(path);
  if ((await folderPathKind(realRoot, parent)) !== "plain") return "gone";
  if (await isSatelliteState(realRoot, join(realRoot, parent))) return refusedStamp;
  try {
    const entry = await lstat(join(realRoot, path), { bigint: true });
    if ((await folderPathKind(realRoot, parent)) !== "plain") return "gone";
    return stampOf(entry);
  } catch {
    return "gone";
  }
}

export function markStuck(root: string, work: Promise<unknown>): void {
  rootsWithStuckReads.set(root, (rootsWithStuckReads.get(root) ?? 0) + 1);
  const release = () => {
    const left = (rootsWithStuckReads.get(root) ?? 1) - 1;
    if (left === 0) rootsWithStuckReads.delete(root);
    else rootsWithStuckReads.set(root, left);
  };
  void work.then(release, release);
}

async function gitOutput(
  folder: string,
  args: string[],
  signal?: AbortSignal,
  bytes = false,
): Promise<{ stdout: string } | GitStop | undefined> {
  const run = await readGit(folder, args, gitReadMs, signal, {
    gitVariables: storedObjects,
    bytes,
  });
  if (typeof run === "string") return run;
  return run.exitCode === 0 ? run : undefined;
}

function isHung(output: Awaited<ReturnType<typeof gitOutput>>): boolean {
  return output === "time" || output === "stuck";
}

function stdoutOf(output: Awaited<ReturnType<typeof gitOutput>>): string | undefined {
  return typeof output === "object" ? output.stdout : undefined;
}

async function objectLength(folder: string, signal?: AbortSignal) {
  const known = objectLengths.get(folder);
  if (known !== undefined) return known;
  const format = stdoutOf(await gitOutput(folder, ["rev-parse", "--show-object-format"], signal));
  const length = format === undefined ? undefined : objectFormatLengths.get(format);
  if (length !== undefined) objectLengths.set(folder, length);
  return length;
}

export async function isObjectName(
  folder: string,
  name: string,
  signal?: AbortSignal,
): Promise<boolean> {
  return oidPattern.test(name) && (await objectLength(folder, signal)) === name.length;
}

export function isChangePath(path: string, platform: NodeJS.Platform = process.platform): boolean {
  if (path.length === 0 || path.length > changesLimits.pathChars) return false;
  if (path.includes("\0") || path.includes("\ufffd") || drivePrefix.test(path)) return false;
  if (posix.isAbsolute(path) || win32.isAbsolute(path)) return false;
  return path.split("/").every((segment) => isChangeSegment(segment, platform));
}

function looksBinary(bytes: Uint8Array): boolean {
  return bytes.subarray(0, changesLimits.binaryProbe).includes(0);
}

export function lineCount(text: string): number {
  let lines = 0;
  for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) lines += 1;
  return text !== "" && !text.endsWith("\n") ? lines + 1 : lines;
}

export async function readWorktreeSide(
  root: string,
  path: string,
  bytes: number = changesLimits.sideBytes,
): Promise<SideRead> {
  if (!isChangePath(path)) return unreadable;
  if (rootsWithStuckReads.has(root)) return hung;
  const work = confinedSide(root, path, bytes).catch((error: unknown) =>
    isMissing(error) ? gone : refused,
  );
  const read = await withinTime(work, gitReadMs);
  if (read !== undefined) return read;
  markStuck(root, work);
  return hung;
}

export async function worktreeStamps(
  root: string,
  paths: readonly string[],
  signal: AbortSignal,
): Promise<Map<string, string>> {
  const stamps = new Map<string, string>();
  if (rootsWithStuckReads.has(root)) return stamps;
  const pass = { late: false };
  const work = (async () => {
    const realRoot = await realpathOrUndefined(root);
    for (const path of paths) {
      if (signal.aborted || pass.late) return;
      stamps.set(path, await fileStamp(realRoot, path));
    }
  })();
  const finished = await withinTime(
    work.then(() => true),
    gitReadMs,
  );
  if (finished === undefined) {
    pass.late = true;
    markStuck(root, work);
  }
  return new Map(stamps);
}

export async function readBlobSide(
  folder: string,
  oid: string,
  signal?: AbortSignal,
): Promise<SideRead> {
  if (allZeros.test(oid) || !(await isObjectName(folder, oid, signal))) return refused;
  const sized = await gitOutput(folder, ["cat-file", "-s", oid], signal);
  if (isHung(sized)) return hung;
  const size = sizeOutput.exec(stdoutOf(sized) ?? "");
  if (size?.[1] === undefined) return notLocal;
  if (Number(size[1]) > changesLimits.sideBytes) return large;
  const read = await gitOutput(folder, ["cat-file", "blob", oid], signal, true);
  if (isHung(read)) return hung;
  const content = stdoutOf(read);
  if (content === undefined) return gone;
  if (content.length > changesLimits.sideBytes) return large;
  return decodedText(Buffer.from(content, "latin1"));
}

async function convertsOnCommit(folder: string, path: string, signal?: AbortSignal) {
  const listed = stdoutOf(
    await gitOutput(
      folder,
      ["--literal-pathspecs", "ls-files", "--eol", "-z", "--cached", "--others", "--", path],
      signal,
    ),
  );
  const [, index = "", worktree = "", attribute = ""] = eolEntry.exec(listed ?? "") ?? [];
  if (listed === undefined || attribute === "-text") return false;
  if (attribute.startsWith("text") && !attribute.startsWith("text=auto")) return true;
  if (attribute === "") {
    const autocrlf = stdoutOf(
      await gitOutput(folder, ["config", "--get", "core.autocrlf"], signal),
    );
    if (!autocrlfOn.test(autocrlf?.trim() ?? "")) return false;
  }
  return convertedOnDisk.has(worktree) && !convertedOnDisk.has(index) && index !== "-text";
}

export async function asGitStores(
  folder: string,
  path: string,
  side: SideRead,
  signal?: AbortSignal,
): Promise<SideRead> {
  if (side.kind !== "text" || !side.text.includes("\r\n")) return side;
  if (!(await convertsOnCommit(folder, path, signal))) return side;
  return { kind: "text", text: side.text.replaceAll("\r\n", "\n") };
}
