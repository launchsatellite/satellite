import { lstat, realpath } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { bridgeLimits } from "../../shared/bridge-contract.ts";
import { openedBytes } from "../changes/file-sides.ts";
import {
  comparablePath,
  isDevicePath,
  isNetworkPath,
  realpathOrUndefined,
  samePath,
} from "../platform/paths.ts";
import { commonFolder, type WorktreeList } from "./worktree-list.ts";

const checkedEntries = bridgeLimits.outsideWorktreesPerProject;
const linkBytes = 8192n;
const pointerLine = /^gitdir: ([^\r\n]+)\r?\n?$/;
const recordLine = /^([^\r\n]+)\r?\n?$/;
const utf8 = new TextDecoder("utf-8", { fatal: true });

async function pathIn(file: string, shape: RegExp): Promise<string | undefined> {
  const entry = await lstat(file, { bigint: true });
  if (!entry.isFile() || entry.size > linkBytes) return undefined;
  const bytes = await openedBytes(file, entry);
  if (!(bytes instanceof Uint8Array)) return undefined;
  const path = shape.exec(utf8.decode(bytes))?.[1];
  return path === undefined ? undefined : resolve(dirname(file), path);
}

async function realTarget(path: string, expected: string): Promise<string | undefined> {
  const elsewhere = isNetworkPath(path) || isDevicePath(path);
  return elsewhere && !samePath(path, expected) ? undefined : realpath(path);
}

async function isOwnWorktree(records: string, worktree: string): Promise<boolean> {
  const link = join(worktree, ".git");
  const named = await pathIn(link, pointerLine);
  if (named === undefined) return false;
  const record = await realTarget(named, join(records, basename(named)));
  if (record === undefined || dirname(record) !== records) return false;
  const back = await pathIn(join(record, "gitdir"), recordLine);
  if (back === undefined) return false;
  const real = await realpath(link);
  return (await realTarget(back, real)) === real;
}

export async function ownWorktreeEntries(
  folder: string,
  entries: readonly string[],
  listed: WorktreeList | undefined,
  signal?: AbortSignal,
): Promise<ReadonlySet<string>> {
  const own = new Set<string>();
  const nested = entries.filter((entry) => entry.endsWith("/") && !entry.includes("�"));
  if (nested.length === 0 || listed?.separator !== "\0") return own;
  const root = (await realpathOrUndefined(folder)) ?? folder;
  const paths = new Set(
    listed.worktrees
      .filter((worktree) => !worktree.prunable)
      .map((worktree) => comparablePath(worktree.path)),
  );
  const candidates = nested
    .filter((entry) => paths.has(comparablePath(join(root, entry))))
    .slice(0, checkedEntries);
  if (candidates.length === 0) return own;
  const common = await commonFolder(root, signal).catch(() => undefined);
  if (common === undefined) return own;
  for (const entry of candidates) {
    if (signal?.aborted === true) break;
    const proven = isOwnWorktree(join(common, "worktrees"), join(root, entry));
    if (await proven.catch(() => false)) own.add(entry);
  }
  return own;
}
