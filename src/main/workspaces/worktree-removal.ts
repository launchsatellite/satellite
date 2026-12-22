import { lstat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import type { ToolRun } from "../platform/tools.ts";
import { answerWithin } from "../projects/repository-check.ts";
import {
  findLinks,
  linkWalkLimits,
  removeLink,
  type FoundLinks,
  type ReadEntry,
} from "./folder-links.ts";
import { isInsidePath, samePath } from "../platform/paths.ts";
import { readStatus, type StatusEntry } from "./changed-files.ts";
import { runGit, worktreeRemoveMs } from "./git-command.ts";
import { listWorktrees } from "./worktree-list.ts";

export type Why = "unreadable" | "limits" | "late";
export type Boundary =
  { kind: "clear" } | { kind: "mount"; at: string } | { kind: "unchecked"; why: Why };
export type Kept =
  | Exclude<Boundary, { kind: "clear" }>
  | { kind: "link"; at: string }
  | { kind: "worktree"; at: string };
export type Removal =
  | { kind: "kept"; kept: Kept; linksRemoved: number }
  | { kind: "changed"; linksRemoved: number }
  | { kind: "ran"; run: ToolRun | undefined; forced: boolean; linksRemoved: number };
export type Walked =
  | Extract<Removal, { kind: "kept" }>
  | {
      kind: "walked";
      path: string;
      links: readonly string[];
      repositories: readonly string[];
    };
export interface Inside {
  boundary: Boundary;
  repositories: string[];
}
interface RemovalOptions {
  force: boolean;
  locked: boolean;
  agreed?: readonly StatusEntry[];
  cleanLinks?: readonly string[];
  read?: ReadEntry;
}

const placeLimit = 300;
const lateWalk: Extract<Boundary, { kind: "unchecked" }> = { kind: "unchecked", why: "late" };
const uncleanAnswer = "contains modified or untracked files, use --force to delete it";

function relativePlace(folder: string, path: string): string {
  return relative(folder, path).split(sep).join("/");
}

function placeIn(folder: string, path: string): string {
  return relativePlace(folder, path).slice(0, placeLimit);
}

async function walk(folder: string, read?: ReadEntry): Promise<FoundLinks | "late"> {
  const bounds = {
    entries: linkWalkLimits.entries,
    depth: linkWalkLimits.depth,
    deadline: Date.now() + linkWalkLimits.ms,
  };
  return answerWithin(findLinks(folder, bounds, read), linkWalkLimits.ms);
}

function boundaryOf(folder: string, found: FoundLinks): Boundary {
  if (found.mount !== null) return { kind: "mount", at: placeIn(folder, found.mount) };
  if (found.unchecked !== null) return { kind: "unchecked", why: found.unchecked };
  return { kind: "clear" };
}

export function uncheckedBecause(why: Why): string {
  switch (why) {
    case "unreadable":
      return "Satellite can't read every folder inside it, so it can't rule out a folder from another drive there";
    case "limits":
      return "it holds more than Satellite checks for links and folders from another drive, 1000000 entries, 256 folders deep or 60 seconds";
    case "late":
      return "a folder inside it didn't answer within 60 seconds, so Satellite can't check it for links and folders from another drive";
  }
}

export function uncheckedFix(why: Why, retry: string): string {
  switch (why) {
    case "unreadable":
      return `Make its folders readable, with names in UTF-8, then ${retry}.`;
    case "limits":
      return "Check that it holds no folder from another drive, then remove it with git worktree remove in a terminal.";
    case "late":
      return `Check the drives mounted inside it, then ${retry}.`;
  }
}

function repositoriesOf(folder: string, found: FoundLinks): string[] {
  return [...new Set(found.repositories)].map((path) => relativePlace(folder, path)).sort();
}

export async function lookInside(folder: string, read?: ReadEntry): Promise<Inside> {
  const found = await walk(folder, read);
  if (found === "late") return { boundary: lateWalk, repositories: [] };
  return { boundary: boundaryOf(folder, found), repositories: repositoriesOf(folder, found) };
}

export async function walkForRemoval(path: string, read?: ReadEntry): Promise<Walked> {
  const found = await walk(path, read);
  if (found === "late") return { kind: "kept", kept: lateWalk, linksRemoved: 0 };
  const boundary = boundaryOf(path, found);
  if (boundary.kind !== "clear") return { kind: "kept", kept: boundary, linksRemoved: 0 };
  return { kind: "walked", path, links: found.links, repositories: repositoriesOf(path, found) };
}

function refusedAsUnclean(run: ToolRun | undefined): boolean {
  return run !== undefined && run.exitCode !== 0 && run.stderr.includes(uncleanAnswer);
}

async function heldWorktree(root: string, path: string): Promise<Kept | undefined> {
  const listing = await listWorktrees(root);
  if (listing === undefined) return { kind: "unchecked", why: "unreadable" };
  const held = listing.worktrees.find(
    (worktree) =>
      !worktree.prunable && !samePath(worktree.path, path) && isInsidePath(path, worktree.path),
  );
  return held === undefined ? undefined : { kind: "worktree", at: placeIn(path, held.path) };
}

function foldName(place: string): string {
  return place.normalize("NFC").toLowerCase();
}

async function linkIdentity(path: string): Promise<string | undefined> {
  const entry = await lstat(path, { bigint: true }).catch(() => undefined);
  return entry?.isSymbolicLink() === true ? `${String(entry.dev)} ${String(entry.ino)}` : undefined;
}

async function identities(folder: string, places: readonly string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (const place of places) {
    const id = await linkIdentity(join(folder, place));
    if (id !== undefined) found.add(id);
  }
  return found;
}

async function onlyAgreed(
  path: string,
  agreed: readonly StatusEntry[],
  removed: readonly string[],
  repositories: readonly string[],
): Promise<boolean> {
  const status = await readStatus(path);
  if (status === undefined) return false;
  const within = (places: readonly string[], { path: place }: StatusEntry) =>
    places.some((one) => foldName(place) === one || foldName(place).startsWith(`${one}/`));
  const links = removed.map(foldName);
  const nested = repositories.map(foldName);
  const keyOf = (entry: StatusEntry) => `${entry.code} ${entry.path}`;
  const before = new Set(agreed.map(keyOf));
  const now = new Set(status.entries.map(keyOf));
  return (
    status.entries.every(
      (entry) =>
        before.has(keyOf(entry)) ||
        (entry.code[1] === "D" && within(links, entry)) ||
        (entry.code === "??" && within(nested, entry)),
    ) &&
    agreed.every((entry) => now.has(keyOf(entry)) || within(links, entry) || within(nested, entry))
  );
}

function gitRemove(
  root: string,
  path: string,
  force: readonly string[],
): Promise<ToolRun | undefined> {
  return runGit(
    root,
    [
      "-c",
      "status.showUntrackedFiles=all",
      "worktree",
      "remove",
      ...force,
      "--end-of-options",
      path,
    ],
    worktreeRemoveMs,
    undefined,
    { filtersOf: path },
  );
}

async function linksToRemove(
  path: string,
  found: readonly string[],
  cleanLinks: readonly string[],
  repositories: readonly string[],
): Promise<{ outer: string[]; nested: string[] }> {
  const clean = await identities(path, cleanLinks);
  const outer: string[] = [];
  const nested: string[] = [];
  for (const link of found) {
    const id = clean.size === 0 ? undefined : await linkIdentity(link);
    if (id !== undefined && clean.has(id)) continue;
    const place = relativePlace(path, link);
    (repositories.some((one) => place.startsWith(`${one}/`)) ? nested : outer).push(link);
  }
  return { outer, nested };
}

export async function removeWalked(
  root: string,
  { path, links: found, repositories }: Extract<Walked, { kind: "walked" }>,
  { force, locked, agreed, cleanLinks = [] }: Omit<RemovalOptions, "read">,
): Promise<Removal> {
  const { outer, nested } = await linksToRemove(path, found, cleanLinks, repositories);
  const removed: string[] = [];
  const removeAll = async (links: readonly string[]): Promise<Kept | undefined> => {
    for (const link of links) {
      if (!(await removeLink(link))) return { kind: "link", at: placeIn(path, link) };
      removed.push(relativePlace(path, link));
    }
    return links.length === 0 ? undefined : heldWorktree(root, path);
  };
  const kept = (await heldWorktree(root, path)) ?? (await removeAll(outer));
  if (kept !== undefined) return { kind: "kept", kept, linksRemoved: removed.length };
  if (
    nested.length > 0 &&
    agreed !== undefined &&
    !(await onlyAgreed(path, agreed, removed, repositories))
  ) {
    return { kind: "changed", linksRemoved: removed.length };
  }
  const keptNested = await removeAll(nested);
  const linksRemoved = removed.length;
  if (keptNested !== undefined) return { kind: "kept", kept: keptNested, linksRemoved };
  const first = locked ? ["--force", "--force"] : force ? ["--force"] : [];
  const run = await gitRemove(root, path, first);
  if (first.length > 0 || agreed === undefined || !refusedAsUnclean(run)) {
    return { kind: "ran", run, forced: first.length > 0, linksRemoved };
  }
  if (agreed.length === 0) return { kind: "changed", linksRemoved };
  const keptLast = await heldWorktree(root, path);
  if (keptLast !== undefined) return { kind: "kept", kept: keptLast, linksRemoved };
  if (!(await onlyAgreed(path, agreed, removed, repositories))) {
    return { kind: "changed", linksRemoved };
  }
  const forcedRun = await gitRemove(root, path, ["--force"]);
  return { kind: "ran", run: forcedRun, forced: true, linksRemoved };
}

export async function removeWorktree(
  root: string,
  path: string,
  options: RemovalOptions,
): Promise<Removal> {
  const walked = await walkForRemoval(path, options.read);
  return walked.kind === "kept" ? walked : removeWalked(root, walked, options);
}
