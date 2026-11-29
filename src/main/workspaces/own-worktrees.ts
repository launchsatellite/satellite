import { lstat, realpath } from "node:fs/promises";
import { join, posix, win32 } from "node:path";
import { bridgeLimits } from "../../shared/bridge-contract.ts";
import {
  confinedFolder,
  isChangePath,
  markStuck,
  openedBytes,
  rootsWithStuckReads,
  withinTime,
} from "../changes/file-sides.ts";
import { isSafeFileName, isShortName } from "../platform/file-system.ts";
import { gitReadMs } from "./git-command.ts";
import { commonFolderPath, type WorktreeList } from "./worktree-list.ts";

interface Records {
  folder: string;
  aliases: readonly string[];
}
type Stopped = () => boolean;

const checkedEntries = bridgeLimits.outsideWorktreesPerProject;
const linkBytes = 8192n;
const pointerLine = /^gitdir: ([^\r\n]+)\r?\n?$/;
const driveRelative = /^[a-z]:(?![\\/])/i;
const recordLine = /^([^\r\n]+)\r?\n?$/;
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function pathsOf(platform: NodeJS.Platform) {
  return platform === "win32" ? win32 : posix;
}

export function spelledPath(path: string, platform: NodeJS.Platform = process.platform): string {
  const full = pathsOf(platform).resolve(path);
  if (platform === "darwin") return full.normalize("NFC");
  return platform === "win32" ? full.replace(/^[a-z]:/, (drive) => drive.toUpperCase()) : full;
}

function plainPath(from: string, text: string, platform: NodeJS.Platform): string | undefined {
  if (platform === "win32" && driveRelative.test(text)) return undefined;
  const parts = text.split(platform === "win32" ? /[\\/]/ : "/");
  const down = parts.findIndex((part) => part !== "..");
  if (down !== -1 && parts.includes("..", down)) return undefined;
  return pathsOf(platform).resolve(from, text);
}

export function recordName(
  worktree: string,
  text: string,
  aliases: readonly string[],
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const paths = pathsOf(platform);
  const named = plainPath(worktree, text, platform);
  if (named === undefined) return undefined;
  const name = paths.basename(named);
  if (!isSafeFileName(name, platform) || isShortName(name, platform)) return undefined;
  const folder = spelledPath(paths.dirname(named), platform);
  return aliases.some((alias) => spelledPath(alias, platform) === folder) ? name : undefined;
}

export function namesLink(
  record: string,
  text: string,
  aliases: readonly string[],
  platform: NodeJS.Platform = process.platform,
): boolean {
  const named = plainPath(record, text, platform);
  if (named === undefined) return false;
  const link = spelledPath(named, platform);
  return aliases.some((alias) => spelledPath(alias, platform) === link);
}

async function lineIn(file: string, shape: RegExp, stopped: Stopped): Promise<string | undefined> {
  if (stopped()) return undefined;
  const entry = await lstat(file, { bigint: true });
  if (stopped() || !entry.isFile() || entry.size > linkBytes) return undefined;
  const bytes = await openedBytes(file, entry);
  return bytes instanceof Uint8Array ? shape.exec(utf8.decode(bytes))?.[1] : undefined;
}

async function isOwnWorktree(
  root: string,
  path: string,
  records: Records,
  stopped: Stopped,
): Promise<boolean> {
  const worktree = await confinedFolder(root, path);
  if (typeof worktree !== "string") return false;
  const link = join(worktree, ".git");
  const pointer = await lineIn(link, pointerLine, stopped);
  if (pointer === undefined) return false;
  const name = recordName(worktree, pointer, records.aliases);
  if (name === undefined || stopped()) return false;
  const record = join(records.folder, name);
  if (!(await lstat(record)).isDirectory()) return false;
  const back = await lineIn(join(record, "gitdir"), recordLine, stopped);
  return back !== undefined && namesLink(record, back, [link, join(root, path, ".git")]);
}

async function provenEntries(
  folder: string,
  nested: readonly string[],
  listed: WorktreeList,
  stopped: Stopped,
  pass: { inGit: boolean },
  signal: AbortSignal,
): Promise<ReadonlySet<string>> {
  const own = new Set<string>();
  const root = await realpath(folder);
  const paths = new Set(
    listed.worktrees
      .filter((worktree) => !worktree.prunable)
      .map((worktree) => spelledPath(worktree.path)),
  );
  const candidates = nested
    .filter((entry) => paths.has(spelledPath(join(root, entry))))
    .slice(0, checkedEntries);
  if (candidates.length === 0 || stopped()) return own;
  pass.inGit = true;
  const common = await commonFolderPath(root, signal);
  pass.inGit = false;
  if (common === undefined || stopped()) return own;
  const named = join(common, "worktrees");
  const real = await realpath(named);
  const records = { folder: real, aliases: [named, real] };
  for (const entry of candidates) {
    if (stopped()) break;
    const proven = isOwnWorktree(folder, entry.slice(0, -1), records, stopped);
    if (await proven.catch(() => false)) own.add(entry);
  }
  return own;
}

export async function ownWorktreeEntries(
  folder: string,
  entries: readonly string[],
  listed: WorktreeList | undefined,
  signal?: AbortSignal,
): Promise<ReadonlySet<string>> {
  const none: ReadonlySet<string> = new Set();
  const nested = entries.filter((entry) => entry.endsWith("/") && isChangePath(entry.slice(0, -1)));
  if (nested.length === 0 || listed?.separator !== "\0") return none;
  if (rootsWithStuckReads.has(folder)) return none;
  const late = new AbortController();
  const stop = signal === undefined ? late.signal : AbortSignal.any([signal, late.signal]);
  const pass = { inGit: false };
  const stopped = () => stop.aborted;
  const work = provenEntries(folder, nested, listed, stopped, pass, stop).catch(() => none);
  const own = await withinTime(work, gitReadMs);
  if (own === undefined) {
    late.abort();
    if (!pass.inGit) markStuck(folder, work);
    else {
      void withinTime(work, gitReadMs).then((ended) => {
        if (ended === undefined) markStuck(folder, work);
      });
    }
  }
  return own === undefined || stopped() ? none : own;
}
