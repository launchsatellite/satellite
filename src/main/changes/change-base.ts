import { isBranchName } from "../../shared/workspace-name.ts";
import type { ToolRun } from "../platform/tools.ts";
import { samePath } from "../platform/paths.ts";
import { defaultStart } from "../workspaces/create-steps.ts";
import { gitReadMs, storedObjects, runGit } from "../workspaces/git-command.ts";
import { isObjectName } from "./file-sides.ts";

interface ChangeBase {
  ref: string;
  name: string;
  branch: string;
  oid: string;
}
interface Compared {
  head: string | null;
  branch: string | null;
  into: string | null;
}
type NoBase = "main-workspace" | "main-detached" | "gone";
type BaseLookup =
  { kind: "base"; base: ChangeBase } | { kind: "none"; why: NoBase } | { kind: "failed" };

const cachedAnswers = 256;
const forks = new Map<string, string>();
const holds = new Map<string, boolean>();
const moved =
  /^(?:(?:merge|pull|fetch) (.*): fast-forward|(?:branch|reset): (?:reset|moving) to (.*))/i;
const failed: BaseLookup = { kind: "failed" };

function remember<T>(answers: Map<string, T>, key: string, answer: T): void {
  answers.set(key, answer);
  const oldest = answers.keys().next().value;
  if (answers.size > cachedAnswers && oldest !== undefined) answers.delete(oldest);
}

function lookupOf(base: ChangeBase | null | undefined, why: NoBase): BaseLookup {
  if (base === undefined) return failed;
  return base === null ? { kind: "none", why } : { kind: "base", base };
}

function oneLine(stdout: string): string {
  return stdout.endsWith("\n") ? stdout.slice(0, -1) : "";
}

async function commitOid(folder: string, spec: string, signal?: AbortSignal) {
  const run = await runGit(folder, ["rev-parse", "--verify", "--quiet", spec], gitReadMs, signal, {
    gitVariables: storedObjects,
  });
  if (run === undefined) return undefined;
  if (run.exitCode === 1) return null;
  const oid = oneLine(run.stdout);
  return run.exitCode === 0 && (await isObjectName(folder, oid, signal)) ? oid : undefined;
}

async function baseAt(
  root: string,
  place: "heads" | `remotes/${string}`,
  branch: string,
  signal?: AbortSignal,
): Promise<ChangeBase | null | undefined> {
  const name = place === "heads" ? branch : `${place.slice("remotes/".length)}/${branch}`;
  const ref = `refs/${place}/${branch}`;
  const oid = await commitOid(root, `${ref}^{commit}`, signal);
  return typeof oid === "string" ? { ref, name, branch, oid } : oid;
}

async function heldBase(
  root: string,
  remote: string | null,
  branch: string,
  signal?: AbortSignal,
): Promise<ChangeBase | null | undefined> {
  const pushed = remote === null ? null : await baseAt(root, `remotes/${remote}`, branch, signal);
  return pushed === null ? baseAt(root, "heads", branch, signal) : pushed;
}

function tookFrom({ name, branch }: ChangeBase, how: string): boolean {
  const [, joined, reset] = moved.exec(how) ?? [];
  const from = (joined ?? reset ?? "").split(" ");
  return from.includes(name) || from.includes(branch);
}

async function madeCommits(
  root: string,
  branch: string,
  main: ChangeBase,
  signal?: AbortSignal,
): Promise<Set<string> | null | undefined> {
  const format = ["--encoding=UTF-8", "--format=%H %gs"];
  const args = ["log", "--walk-reflogs", ...format, `refs/heads/${branch}`, "--"];
  const run = await runGit(root, args, gitReadMs, signal, { gitVariables: storedObjects });
  if (run?.exitCode !== 0) return undefined;
  if (run.stdout === "") return null;
  const made = new Set<string>();
  const taken = new Set<string>();
  for (const line of run.stdout.trimEnd().split("\n").reverse()) {
    const [oid = "", ...words] = line.split(" ");
    if (made.has(oid) || taken.has(oid)) continue;
    const how = words.join(" ");
    const began = made.size + taken.size === 0 && !how.startsWith("commit");
    (began || tookFrom(main, how) ? taken : made).add(oid);
  }
  return made;
}

async function isInside(folder: string, oid: string, tip: string, signal?: AbortSignal) {
  const shared = await mergeBase(folder, tip, oid, signal);
  return shared === undefined ? undefined : shared === oid;
}

async function holdsWork(
  root: string,
  { head, branch }: Compared & { head: string },
  main: ChangeBase,
  byDefault: ChangeBase,
  signal?: AbortSignal,
): Promise<boolean | undefined> {
  if (branch === null) return false;
  const key = [root, branch, head, main.ref, main.oid, byDefault.oid].join("\0");
  const known = holds.get(key);
  if (known !== undefined) return known;
  const made = await madeCommits(root, branch, main, signal);
  if (made === undefined) return undefined;
  let held = made === null;
  if (made !== null && made.size > 0) {
    const args = ["rev-list", main.oid, `^${byDefault.oid}`, "--"];
    const run = await runGit(root, args, gitReadMs, signal, { gitVariables: storedObjects });
    if (run?.exitCode !== 0) return undefined;
    held = run.stdout.split("\n").some((oid) => made.has(oid));
  }
  remember(holds, key, held);
  return held;
}

async function nearerMain(
  root: string,
  folder: string,
  compared: Compared,
  byDefault: ChangeBase,
  remote: string,
  signal?: AbortSignal,
): Promise<ChangeBase | null | undefined> {
  const { head } = compared;
  if (head === null || samePath(folder, root)) return null;
  const branch = await currentBranch(root, signal);
  if (branch === undefined) return undefined;
  if (branch === null || branch === byDefault.branch) return null;
  const main = await heldBase(root, remote, branch, signal);
  if (main === null || main === undefined) return main;
  const [fork, defaultFork] = await Promise.all([
    mergeBase(folder, head, main.oid, signal),
    mergeBase(folder, head, byDefault.oid, signal),
  ]);
  if (fork === undefined || defaultFork === undefined) return undefined;
  if (fork === null || fork === defaultFork) return null;
  const closer = defaultFork === null || (await isInside(folder, defaultFork, fork, signal));
  if (closer !== true) return closer === undefined ? undefined : null;
  const held = await holdsWork(root, { ...compared, head }, main, byDefault, signal);
  if (held === undefined) return undefined;
  return held ? null : main;
}

export async function headOid(
  folder: string,
  signal?: AbortSignal,
): Promise<string | null | undefined> {
  return commitOid(folder, "HEAD^{commit}", signal);
}

export async function currentBranch(
  folder: string,
  signal?: AbortSignal,
): Promise<string | null | undefined> {
  const run = await runGit(folder, ["branch", "--show-current"], gitReadMs, signal, {
    gitVariables: storedObjects,
  });
  if (run?.exitCode !== 0) return undefined;
  const branch = oneLine(run.stdout);
  return isBranchName(branch) ? branch : null;
}

export async function resolveBase(
  root: string,
  folder: string,
  compared: Compared,
  signal?: AbortSignal,
  remotes?: Promise<ToolRun | undefined>,
): Promise<BaseLookup> {
  const start = await defaultStart(root, remotes, signal);
  if (start === undefined || (start.remote !== null && start.unread === true)) return failed;
  const { remote } = start;
  if (remote !== null && compared.into !== null) {
    const into = await baseAt(root, `remotes/${remote}`, compared.into, signal);
    if (into !== null) return lookupOf(into, "gone");
  }
  if (remote !== null && start.branch !== null) {
    const byDefault = await baseAt(root, `remotes/${remote}`, start.branch, signal);
    if (byDefault === null || byDefault === undefined) return lookupOf(byDefault, "gone");
    const nearer = await nearerMain(root, folder, compared, byDefault, remote, signal);
    return lookupOf(nearer === null ? byDefault : nearer, "gone");
  }
  if (samePath(folder, root)) return lookupOf(null, "main-workspace");
  const branch = await currentBranch(root, signal);
  if (branch === undefined) return failed;
  if (branch === null) return lookupOf(null, "main-detached");
  return lookupOf(await heldBase(root, remote, branch, signal), "gone");
}

export async function mergeBase(
  folder: string,
  head: string,
  base: string,
  signal?: AbortSignal,
): Promise<string | null | undefined> {
  if (!(await isObjectName(folder, head, signal)) || !(await isObjectName(folder, base, signal))) {
    return undefined;
  }
  const key = `${folder}\0${head}\0${base}`;
  const known = forks.get(key);
  if (known !== undefined) return known;
  const run = await runGit(folder, ["merge-base", head, base], gitReadMs, signal, {
    gitVariables: storedObjects,
  });
  if (run === undefined) return undefined;
  if (run.exitCode === 1) return null;
  const oid = oneLine(run.stdout);
  if (run.exitCode !== 0 || !(await isObjectName(folder, oid, signal))) return undefined;
  remember(forks, key, oid);
  return oid;
}
