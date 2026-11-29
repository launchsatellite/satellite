import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { bridgeLimits } from "../../shared/bridge-contract.ts";
import { comparablePath, realpathOrUndefined, samePath } from "../platform/paths.ts";
import { gitReadMs, runGit } from "./git-command.ts";

export interface ListedWorktree {
  path: string;
  head: string | null;
  branch: string | null;
  detached: boolean;
  bare: boolean;
  locked: boolean;
  initializing: boolean;
  prunable: boolean;
}
type Separator = "\0" | "\n";
export interface WorktreeList {
  worktrees: ListedWorktree[];
  separator: Separator;
}

const branchPrefix = "refs/heads/";
const checkedEntries = bridgeLimits.outsideWorktreesPerProject;
const ownedKept = 512;
const owned = new Set<string>();
let separatorKnownUnsupported = false;

function emptyRecord(): ListedWorktree {
  return {
    path: "",
    head: null,
    branch: null,
    detached: false,
    bare: false,
    locked: false,
    initializing: false,
    prunable: false,
  };
}

function readLine(record: ListedWorktree, label: string, value: string): void {
  if (label === "worktree") record.path = value;
  else if (label === "HEAD") record.head = /^0+$/.test(value) ? null : value;
  else if (label === "branch") {
    record.branch = value.startsWith(branchPrefix) ? value.slice(branchPrefix.length) : value;
  } else if (label === "detached") record.detached = true;
  else if (label === "bare") record.bare = true;
  else if (label === "locked") {
    record.locked = true;
    record.initializing = value === "initializing";
  } else if (label === "prunable") record.prunable = true;
}

async function listWith(root: string, separator: Separator, signal?: AbortSignal) {
  const args = ["worktree", "list", "--porcelain", ...(separator === "\0" ? ["-z"] : [])];
  return runGit(root, args, gitReadMs, signal);
}

export function parseWorktreeList(stdout: string, separator: Separator): ListedWorktree[] {
  const worktrees: ListedWorktree[] = [];
  let record = emptyRecord();
  for (const line of [...stdout.split(separator), ""]) {
    if (line === "") {
      if (record.path !== "") worktrees.push(record);
      record = emptyRecord();
      continue;
    }
    const space = line.indexOf(" ");
    if (space === -1) readLine(record, line, "");
    else readLine(record, line.slice(0, space), line.slice(space + 1));
  }
  return worktrees;
}

export async function listWorktrees(
  root: string,
  signal?: AbortSignal,
): Promise<WorktreeList | undefined> {
  let separator: Separator = separatorKnownUnsupported ? "\n" : "\0";
  let run = await listWith(root, separator, signal);
  if (separator === "\0" && run?.exitCode === 129 && run.stderr.includes("unknown switch")) {
    separatorKnownUnsupported = true;
    separator = "\n";
    run = await listWith(root, separator, signal);
  }
  if (run?.exitCode !== 0) return undefined;
  return { worktrees: parseWorktreeList(run.stdout, separator), separator };
}

async function commonFolder(folder: string, signal?: AbortSignal): Promise<string | undefined> {
  const run = await runGit(
    folder,
    ["rev-parse", "--path-format=absolute", "--git-common-dir"],
    gitReadMs,
    signal,
  );
  const answer = run?.exitCode === 0 ? run.stdout.replace(/\r?\n$/, "") : "";
  if (answer === "" || answer.includes("\n")) return undefined;
  return realpathOrUndefined(answer);
}

export async function sharesRepository(
  root: string,
  worktree: string,
  signal?: AbortSignal,
): Promise<boolean> {
  const [own, its] = await Promise.all([
    commonFolder(root, signal),
    commonFolder(worktree, signal),
  ]);
  return own !== undefined && its !== undefined && samePath(own, its);
}

async function isOwnWorktree(
  root: string,
  worktree: string,
  signal: AbortSignal,
): Promise<boolean> {
  const link = await lstat(join(worktree, ".git"), { bigint: true }).catch(() => undefined);
  if (link?.isFile() !== true || signal.aborted) return false;
  const key = [root, worktree, link.ino, link.size, link.mtimeNs, link.ctimeNs].join("\0");
  if (owned.has(key)) return true;
  const shared = await sharesRepository(root, worktree, signal).catch(() => false);
  if (!shared) return false;
  owned.add(key);
  const oldest = owned.values().next().value;
  if (owned.size > ownedKept && oldest !== undefined) owned.delete(oldest);
  return true;
}

export async function ownWorktreeEntries(
  folder: string,
  entries: readonly string[],
  listed: WorktreeList | undefined,
  signal?: AbortSignal,
): Promise<ReadonlySet<string>> {
  const own = new Set<string>();
  const nested = entries.filter((entry) => entry.endsWith("/") && !entry.includes("\ufffd"));
  if (nested.length === 0 || listed?.separator !== "\0") return own;
  const root = (await realpathOrUndefined(folder)) ?? folder;
  const paths = new Set(
    listed.worktrees
      .filter((worktree) => !worktree.prunable)
      .map((worktree) => comparablePath(worktree.path)),
  );
  const late = AbortSignal.timeout(gitReadMs);
  const stop = signal === undefined ? late : AbortSignal.any([signal, late]);
  const candidates = nested
    .filter((entry) => paths.has(comparablePath(join(root, entry))))
    .slice(0, checkedEntries);
  for (const entry of candidates) {
    if (stop.aborted) break;
    if (await isOwnWorktree(root, join(root, entry), stop)) own.add(entry);
  }
  return own;
}
