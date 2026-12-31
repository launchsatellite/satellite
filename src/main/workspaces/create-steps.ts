import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { StartChoice, StartView } from "../../shared/bridge-contract.ts";
import { isBranchName, isStartRef } from "../../shared/workspace-name.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import {
  errorCode,
  folderIdentity,
  noFollow,
  nonBlocking,
  sameIdentity,
  type FolderIdentity,
} from "../platform/file-system.ts";
import { samePath } from "../platform/paths.ts";
import type { ToolRun } from "../platform/tools.ts";
import type { StoredWorkspace } from "../projects/projects-file.ts";
import {
  branchMs,
  fetchMs,
  gitReadMs,
  ignoredListMs,
  lsRemoteMs,
  readGit,
  runGit,
  worktreeAddMs,
  type GitStop,
} from "./git-command.ts";
import { checkIgnored } from "../files/ignore-check.ts";
import { collectIncludedFiles, copyIncludedFiles, type IncludeSelection } from "./include-copy.ts";
import { createIncludeMatcher, parseWorktreeInclude } from "./worktree-include.ts";
import {
  isWorktreeFolder,
  prepareWorktreeFolder,
  projectSegment,
  worktreesRoot,
} from "./worktree-folders.ts";
import { suggestName } from "./workspace-names.ts";
import { listWorktrees } from "./worktree-list.ts";
import type { CreationResult, CreationStepRun } from "./workspace-creation.ts";
import { StepFailure } from "./workspace-creation.ts";
import { removeWorktree, uncheckedBecause, uncheckedFix, type Kept } from "./worktree-removal.ts";

export interface CreationContext {
  home: string;
  root: string;
  project: string;
  name: string;
  start: StartChoice;
  save(workspace: StoredWorkspace): Promise<void>;
  signal: AbortSignal;
}
export interface PreparedWorkspace {
  name: string;
  start: StartView;
  branches: { ref: string; label: string }[];
}
interface MadeFolder extends FolderIdentity {
  path: string;
}
interface Shared {
  oid: string | null;
  branchMade: boolean;
  folder: MadeFolder | null;
  worktreeLeft: boolean;
  included: IncludeSelection | string | null;
}
export type DefaultStart =
  { remote: null; remotes: number } | { remote: string; branch: string | null; unread?: true };

const includeFilesMs = 120_000;

const remotePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const oidPattern = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const signInPattern =
  /unable to get password from user|could not read (?:Username|Password)|terminal prompts disabled|Authentication failed|Permission denied \(publickey/;
const goneOnRemote = "couldn't find remote ref";
const remoteHeadPattern = /^refs\/remotes\/[^/]+\/HEAD$/;
const startPrefixes = ["refs/heads/", "refs/remotes/"];
const includeLimit = 65536;
const ignoreCheckBatch = 5000;
const ignoreSplitRuns = 16;
const leftOutNamed = 3;
const branchListLimit = 200;
const branchLabelLimit = 255;
const excerptLines = 6;
const excerptLimit = 300;
const escapeCharacter = String.fromCharCode(27);
const hiddenMarks = new Set([
  0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069,
]);
const quitSentence = "Satellite stopped making the workspace because it is quitting.";
const checkoutSentence =
  "Git couldn't check out the worktree, or one of the repository's hooks failed.";
const copySentence = "Satellite couldn't copy the files .worktreeinclude lists.";
const includeUnchecked =
  "Git couldn't say which of the files .worktreeinclude lists the new workspace ignores.";
const includeUnreadable =
  ".worktreeinclude isn't a plain file of at most 64 KiB, so Satellite won't read it.";
const includeTooMuch =
  ".worktreeinclude matches more than 10000 files or 1 GiB. Narrow it, then try again.";
const includeTooSlow =
  "Copying the files .worktreeinclude lists took longer than 2 minutes. Narrow it, then try again.";

function label(ref: string): string {
  const prefix = startPrefixes.find((candidate) => ref.startsWith(candidate));
  return prefix === undefined ? ref : ref.slice(prefix.length);
}

function clashesWith(lowerRef: string, wanted: string): boolean {
  return lowerRef === wanted || lowerRef.startsWith(`${wanted}/`);
}

function stopIfQuitting(signal: AbortSignal): void {
  if (!signal.aborted) return;
  const reason: unknown = signal.reason;
  throw new StepFailure(typeof reason === "string" ? reason : quitSentence);
}

async function inStep<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof BridgeFailure) throw new StepFailure(error.message);
    throw error;
  }
}

async function git(
  root: string,
  args: readonly string[],
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<ToolRun | undefined> {
  return inStep(() => runGit(root, args, timeoutMs, signal));
}

function isShown(character: string): boolean {
  const code = character.codePointAt(0) ?? 0;
  if (code === 10) return true;
  return code >= 32 && !(code >= 127 && code <= 159) && !hiddenMarks.has(code);
}

function excerptOf(stderr: string): string | null {
  const [first = "", ...rest] = stderr.split(escapeCharacter);
  const plain = first + rest.map((part) => part.replace(/^\[[0-9;?]*[A-Za-z]/, "")).join("");
  const lines = plain
    .replace(/./gsu, (character) => (isShown(character) ? character : ""))
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .slice(-excerptLines);
  const text = lines.join("\n");
  if (text === "") return null;
  return text.length <= excerptLimit ? text : `…${text.slice(-(excerptLimit - 1))}`;
}

function pickRemote(stdout: string): string | null {
  const remotes = stdout.split("\n").filter((remote) => remote !== "");
  const chosen = remotes.includes("origin") ? "origin" : remotes.length === 1 ? remotes[0] : null;
  return chosen !== undefined && chosen !== null && remotePattern.test(chosen) ? chosen : null;
}

async function cachedDefault(
  root: string,
  remote: string,
  signal?: AbortSignal,
): Promise<string | null | undefined> {
  const run = await runGit(
    root,
    ["symbolic-ref", "--quiet", `refs/remotes/${remote}/HEAD`],
    gitReadMs,
    signal,
  );
  if (run === undefined || (run.exitCode !== 0 && run.exitCode !== 1)) return undefined;
  const prefix = `refs/remotes/${remote}/`;
  const ref = run.exitCode === 0 ? run.stdout.trim() : "";
  const branch = ref.startsWith(prefix) ? ref.slice(prefix.length) : "";
  return isBranchName(branch) ? branch : null;
}

export async function defaultStart(
  root: string,
  listed: Promise<ToolRun | undefined> = runGit(root, ["remote"], gitReadMs),
  signal?: AbortSignal,
): Promise<DefaultStart | undefined> {
  const run = await listed;
  if (run?.exitCode !== 0) return undefined;
  const remote = pickRemote(run.stdout);
  if (remote === null) {
    return { remote, remotes: run.stdout.split("\n").filter((line) => line !== "").length };
  }
  const branch = await cachedDefault(root, remote, signal);
  return branch === undefined ? { remote, branch: null, unread: true } : { remote, branch };
}

async function remoteDefault(root: string, remote: string, signal: AbortSignal) {
  const run = await git(
    root,
    ["ls-remote", "--symref", "--end-of-options", remote, "HEAD"],
    lsRemoteMs,
    signal,
  );
  if (run?.exitCode !== 0) return null;
  const line = run.stdout.split("\n").find((candidate) => candidate.startsWith("ref: refs/heads/"));
  const match = line === undefined ? null : /^ref: refs\/heads\/(.+)\tHEAD$/.exec(line);
  const branch = match?.[1] ?? "";
  return isBranchName(branch) ? branch : null;
}

function fetchBranch(root: string, remote: string, branch: string, signal: AbortSignal) {
  const args = [
    "fetch",
    "--no-tags",
    "--no-recurse-submodules",
    "--no-write-fetch-head",
    "--end-of-options",
    remote,
    `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`,
  ];
  return inStep(() => readGit(root, args, fetchMs, signal));
}

async function refOid(root: string, ref: string): Promise<string | null> {
  const run = await git(root, ["show-ref", "--verify", ref], gitReadMs);
  const oid = run?.exitCode === 0 ? (run.stdout.split(" ")[0] ?? "") : "";
  return oidPattern.test(oid) ? oid : null;
}

async function branchExists(root: string, name: string): Promise<boolean | undefined> {
  const run = await git(root, ["show-ref", "--verify", "--quiet", `refs/heads/${name}`], gitReadMs);
  if (run?.exitCode === 0) return true;
  return run?.exitCode === 1 ? false : undefined;
}

async function branchClash(
  root: string,
  name: string,
  project: string,
): Promise<string | null | undefined> {
  const run = await git(root, ["for-each-ref", "--format=%(refname)", "refs/heads/"], gitReadMs);
  if (run?.exitCode !== 0) return undefined;
  const wanted = `refs/heads/${name}`;
  const refs = run.stdout.split("\n").filter((ref) => ref !== "");
  if (refs.includes(wanted)) return branchTakenSentence(name, project);
  const clash = refs.find((ref) => clashesWith(ref.toLowerCase(), wanted));
  if (clash === undefined) return null;
  return `${project} already has a branch named ${label(clash).slice(0, branchLabelLimit)}, which git can't keep next to ${name} on every system. Pick another name.`;
}

async function isListed(root: string, path: string): Promise<boolean | undefined> {
  const listing = await listWorktrees(root);
  return listing?.worktrees.some((worktree) => samePath(worktree.path, path));
}

async function isMadeFolder(folder: MadeFolder): Promise<boolean> {
  return sameIdentity(await folderIdentity(folder.path), folder);
}

async function isGone(path: string): Promise<boolean> {
  return lstat(path).then(
    () => false,
    (error: unknown) => errorCode(error) === "ENOENT",
  );
}

function isGoneOnRemote(run: ToolRun | GitStop): boolean {
  return typeof run !== "string" && run.stderr.includes(goneOnRemote);
}

async function startFromFetched(
  root: string,
  shared: Shared,
  remote: string,
  branch: string,
  run: ToolRun | GitStop,
  lead = "",
): Promise<string> {
  shared.oid = await refOid(root, `refs/remotes/${remote}/${branch}`);
  const stopped = typeof run === "string";
  if (!stopped && run.exitCode === 0 && shared.oid !== null) {
    return `${lead}Fetched ${branch} from ${remote}.`;
  }
  const signIn = !stopped && signInPattern.test(run.stderr);
  const slow = `Fetching ${branch} from ${remote} took longer than ${String(fetchMs / 1000)} seconds`;
  if (shared.oid === null) {
    const noCopy = `has no copy of ${branch} yet`;
    if (signIn) {
      throw new StepFailure(
        `${lead}Satellite couldn't sign in to ${remote} and ${noCopy}. Set up a credential helper or an ssh agent, or start from a branch you have.`,
      );
    }
    throw new StepFailure(
      run === "time"
        ? `${lead}${slow}, and Satellite ${noCopy}. Run git fetch ${remote} in a terminal, then try again, or start from a branch you have.`
        : `${lead}Satellite couldn't fetch ${branch} from ${remote} and ${noCopy}. Check your connection and try again, or start from a branch you have.`,
    );
  }
  const copy = `so it starts from ${remote}/${branch} as last fetched.`;
  if (signIn) {
    return `${lead}Couldn't sign in to ${remote}, ${copy} Set up a credential helper or an ssh agent to fetch.`;
  }
  return run === "time"
    ? `${lead}${slow}, ${copy} Run git fetch ${remote} in a terminal to catch up.`
    : `${lead}Couldn't fetch ${branch} from ${remote}, ${copy}`;
}

function withoutRemoteWords(project: string, remotes: number): string {
  if (remotes === 0) return `${project} has no remote`;
  return remotes === 1
    ? `${project}'s only remote has a name Satellite won't pass to git`
    : `${project} has several remotes and none is origin`;
}

async function startFromMain(
  root: string,
  project: string,
  shared: Shared,
  remotes: number,
): Promise<string> {
  const main = (await listWorktrees(root))?.worktrees[0];
  if (main === undefined) throw new Error("git worktree list did not answer");
  if (main.head === null || !oidPattern.test(main.head)) {
    throw new StepFailure(
      `${project} has no commits yet. Make a first commit, then make a workspace.`,
    );
  }
  shared.oid = main.head;
  const why = withoutRemoteWords(project, remotes);
  return main.branch !== null && isBranchName(main.branch)
    ? `${why}, so it starts from ${main.branch}.`
    : `${why}, so it starts from the current commit.`;
}

async function startFromDefault(context: CreationContext, shared: Shared): Promise<string> {
  const { root, project, signal } = context;
  const found = await inStep(() => defaultStart(root));
  if (found === undefined) throw new Error("git remote did not answer");
  if (found.remote === null) return startFromMain(root, project, shared, found.remotes);
  const { remote } = found;
  const branch = found.branch ?? (await remoteDefault(root, remote, signal));
  stopIfQuitting(signal);
  if (branch === null) {
    throw new StepFailure(
      `Satellite couldn't find the default branch of ${remote}. Start from a branch you have instead.`,
    );
  }
  const [fetched, current] = await Promise.all([
    fetchBranch(root, remote, branch, signal),
    found.branch === null ? branch : remoteDefault(root, remote, signal),
  ]);
  stopIfQuitting(signal);
  if (current !== null && current !== branch) {
    const moved = await fetchBranch(root, remote, current, signal);
    stopIfQuitting(signal);
    const lead = `${remote}'s default branch is ${current} now. `;
    const detail = await startFromFetched(root, shared, remote, current, moved, lead);
    return `${detail} Run git remote set-head ${remote} --auto so Changes compares with it too.`;
  }
  if (isGoneOnRemote(fetched)) {
    throw new StepFailure(
      `${remote} no longer has ${branch}. Run git remote set-head ${remote} --auto, then try again, or start from a branch you have.`,
    );
  }
  return startFromFetched(root, shared, remote, branch, fetched);
}

async function remoteBranch(root: string, ref: string, signal: AbortSignal) {
  const [, remote = "", branch = ""] = /^refs\/remotes\/([^/]+)\/(.+)$/.exec(ref) ?? [];
  if (!remotePattern.test(remote) || !isBranchName(branch)) return null;
  const run = await git(root, ["remote"], gitReadMs, signal);
  return run?.exitCode === 0 && run.stdout.split("\n").includes(remote) ? { remote, branch } : null;
}

async function startFromRef(
  { root, project, signal }: CreationContext,
  shared: Shared,
  ref: string,
): Promise<string> {
  const upstream = await remoteBranch(root, ref, signal);
  stopIfQuitting(signal);
  if (upstream !== null) {
    const { remote, branch } = upstream;
    const fetched = await fetchBranch(root, remote, branch, signal);
    stopIfQuitting(signal);
    if (!isGoneOnRemote(fetched)) return startFromFetched(root, shared, remote, branch, fetched);
  }
  shared.oid = await refOid(root, ref);
  if (shared.oid === null) {
    throw new StepFailure(
      `${label(ref)} isn't in ${project} anymore. Pick another starting point.`,
    );
  }
  if (upstream !== null) {
    return `${upstream.remote} has no branch named ${upstream.branch}, so it starts from ${label(ref)} as last fetched.`;
  }
  return ref.startsWith("refs/remotes/")
    ? `Starts from ${label(ref)} as last fetched.`
    : `Starts from ${label(ref)}.`;
}

function startStep(context: CreationContext, shared: Shared): CreationStepRun {
  return {
    id: "start",
    async run() {
      const { start } = context;
      shared.included = await selectIncluded(context);
      return start.kind === "default"
        ? startFromDefault(context, shared)
        : startFromRef(context, shared, start.ref);
    },
  };
}

function branchStep(context: CreationContext, shared: Shared): CreationStepRun {
  const { root, name, project, signal } = context;
  const failure = `Git couldn't make the branch ${name}.`;
  return {
    id: "branch",
    async run() {
      const clash = await branchClash(root, name, project);
      if (clash !== null && clash !== undefined) throw new StepFailure(clash);
      if (clash === undefined || shared.oid === null) throw new StepFailure(failure);
      stopIfQuitting(signal);
      const made = await git(
        root,
        ["branch", "--no-track", "--end-of-options", name, shared.oid],
        branchMs,
        signal,
      );
      shared.branchMade = made === undefined || made.exitCode === 0;
      stopIfQuitting(signal);
      if (made?.exitCode !== 0) throw new StepFailure(failure);
      return null;
    },
    async undo() {
      if (!shared.branchMade || shared.oid === null) return true;
      if (shared.worktreeLeft) return false;
      const removed = await git(
        root,
        ["update-ref", "-d", `refs/heads/${name}`, shared.oid],
        branchMs,
      );
      if (removed?.exitCode === 0) return true;
      return (await branchExists(root, name)) === false;
    },
  };
}

async function makeLeafFolder(path: string, name: string, segment: string): Promise<MadeFolder> {
  try {
    await mkdir(path, { mode: 0o700 });
  } catch (error) {
    if (errorCode(error) !== "EEXIST") throw error;
    throw new StepFailure(
      `A folder named ${name} is already in Satellite's worktrees for ${segment}. Pick another name.`,
    );
  }
  const made = await folderIdentity(path);
  if (made === undefined) throw new Error("the new worktree folder is not a folder");
  return { path, ...made };
}

async function isSafeWorktree(home: string, folder: MadeFolder): Promise<boolean> {
  return (await isMadeFolder(folder)) && (await isWorktreeFolder(home, folder.path));
}

function worktreeStep(context: CreationContext, shared: Shared): CreationStepRun {
  const { home, root, name, signal } = context;
  return {
    id: "worktree",
    async run() {
      const prepared = await prepareWorktreeFolder(home, root, name);
      if (!prepared.ok) throw new StepFailure(prepared.refusal);
      if ((await isListed(root, prepared.path)) !== false) {
        throw new StepFailure(
          `Git still lists a worktree at the folder for ${name}. Run git worktree prune, then try again.`,
        );
      }
      stopIfQuitting(signal);
      const folder = await makeLeafFolder(prepared.path, name, prepared.segment);
      shared.folder = folder;
      const added = await inStep(() =>
        runGit(
          root,
          ["worktree", "add", "--end-of-options", folder.path, name],
          worktreeAddMs,
          signal,
          {
            lazyFetch: true,
            answersOnExit: true,
          },
        ),
      );
      stopIfQuitting(signal);
      if (added?.exitCode !== 0) {
        throw new StepFailure(
          checkoutSentence,
          added === undefined ? null : excerptOf(added.stderr),
        );
      }
      if ((await isListed(root, folder.path)) !== true || !(await isSafeWorktree(home, folder))) {
        throw new StepFailure(checkoutSentence);
      }
      return null;
    },
    async undo() {
      const folder = shared.folder;
      if (folder === null) return true;
      shared.worktreeLeft = true;
      if (await isSafeWorktree(home, folder)) {
        const listing = await listWorktrees(root);
        if (listing === undefined) return false;
        const entry = listing.worktrees.find((worktree) => samePath(worktree.path, folder.path));
        if (entry !== undefined) {
          const removal = await removeWorktree(root, folder.path, {
            force: true,
            locked: entry.locked,
          });
          if (removal.kind === "kept") return leftSentence(context, removal.kept);
        }
        if (await isSafeWorktree(home, folder)) {
          await rm(folder.path, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
        }
      }
      shared.worktreeLeft =
        (await isListed(root, folder.path)) !== false || !(await isGone(folder.path));
      return !shared.worktreeLeft;
    },
  };
}

async function readAll(path: string, expected: FolderIdentity): Promise<string> {
  let handle;
  try {
    handle = await open(path, constants.O_RDONLY | noFollow | nonBlocking);
  } catch {
    throw new StepFailure(includeUnreadable);
  }
  try {
    const info = await handle.stat({ bigint: true });
    if (!info.isFile() || info.dev !== expected.dev || info.ino !== expected.ino) {
      throw new StepFailure(includeUnreadable);
    }
    const buffer = Buffer.alloc(includeLimit + 1);
    let length = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
      if (bytesRead === 0) break;
      length += bytesRead;
      if (length > includeLimit) throw new StepFailure(includeUnreadable);
    }
    return buffer.subarray(0, length).toString("utf8");
  } finally {
    await handle.close();
  }
}

async function readInclude(root: string): Promise<string | null> {
  const path = join(root, ".worktreeinclude");
  let entry;
  try {
    entry = await lstat(path, { bigint: true });
  } catch (error) {
    if (errorCode(error) === "ENOENT") return null;
    throw new StepFailure(includeUnreadable);
  }
  if (!entry.isFile() || entry.size > BigInt(includeLimit)) {
    throw new StepFailure(includeUnreadable);
  }
  return readAll(path, entry);
}

async function beforeDeadline<T>(
  work: Promise<T>,
  deadline: number,
  signal: AbortSignal,
): Promise<T | "late"> {
  work.catch(() => undefined);
  const stop = AbortSignal.any([signal, AbortSignal.timeout(Math.max(0, deadline - Date.now()))]);
  if (stop.aborted) return "late";
  const late = new Promise<"late">((resolve) => {
    stop.addEventListener(
      "abort",
      () => {
        resolve("late");
      },
      { once: true },
    );
  });
  return Promise.race([work, late]);
}

function namedList(names: readonly string[]): string {
  const shown = [...names].sort().slice(0, leftOutNamed);
  const more = names.length - shown.length;
  if (more > 0) return `${shown.join(", ")} and ${String(more)} more`;
  return shown.length === 1
    ? (shown[0] ?? "")
    : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1) ?? ""}`;
}

function copiedDetail(
  copied: number,
  skipped: number,
  leftOut: readonly string[],
  unchecked: readonly string[],
): string {
  const count = copied === 1 ? "Copied 1 file." : `Copied ${String(copied)} files.`;
  const parts = [count];
  if (skipped > 0)
    parts.push(`Skipped ${String(skipped)} that were links or already in the checkout.`);
  if (leftOut.length > 0) {
    parts.push(
      `Left out ${String(leftOut.length)} that this workspace's branch doesn't ignore, so git could commit them, ${namedList(leftOut)}.`,
    );
  }
  if (unchecked.length > 0) {
    parts.push(
      `Left out ${String(unchecked.length)} that git wouldn't check in this workspace, because each sits behind a link or inside a submodule or was asked together with one, ${namedList(unchecked)}.`,
    );
  }
  return parts.join(" ");
}

interface IgnoreJudgement {
  ignored: Set<string>;
  unchecked: string[];
}

async function judgeIgnored(
  worktree: string,
  files: readonly string[],
  signal: AbortSignal,
  judged: IgnoreJudgement,
  splits: { left: number },
): Promise<void> {
  const check = await checkIgnored(worktree, files, signal, ignoredListMs);
  stopIfQuitting(signal);
  if (check.kind === "hung" || check.kind === "failed") throw new StepFailure(includeUnchecked);
  if (check.kind === "checked") {
    for (const path of check.ignored) judged.ignored.add(path);
    return;
  }
  if (files.length === 1 || splits.left < 2) {
    judged.unchecked.push(...files);
    return;
  }
  splits.left -= 2;
  const half = Math.ceil(files.length / 2);
  await judgeIgnored(worktree, files.slice(0, half), signal, judged, splits);
  await judgeIgnored(worktree, files.slice(half), signal, judged, splits);
}

async function ignoredInWorktree(
  worktree: string,
  files: readonly string[],
  signal: AbortSignal,
): Promise<IgnoreJudgement> {
  const judged: IgnoreJudgement = { ignored: new Set(), unchecked: [] };
  for (let at = 0; at < files.length; at += ignoreCheckBatch) {
    await judgeIgnored(worktree, files.slice(at, at + ignoreCheckBatch), signal, judged, {
      left: ignoreSplitRuns,
    });
  }
  return judged;
}

async function inCheckout(worktree: string, file: string): Promise<boolean> {
  return lstat(join(worktree, file)).then(
    () => true,
    () => false,
  );
}

async function selectIncluded(context: CreationContext): Promise<IncludeSelection | string> {
  const { root, signal } = context;
  const text = await readInclude(root);
  if (text === null) return "No .worktreeinclude, so nothing to copy.";
  const deadline = Date.now() + includeFilesMs;
  const ignored = await git(
    root,
    [
      "ls-files",
      "-z",
      "--others",
      "--ignored",
      "--exclude-standard",
      "--directory",
      "--no-empty-directory",
    ],
    ignoredListMs,
    signal,
  );
  stopIfQuitting(signal);
  if (ignored?.exitCode !== 0) throw new StepFailure("Git couldn't list the ignored files.");
  const matcher = createIncludeMatcher(parseWorktreeInclude(text));
  const entries = ignored.stdout.split("\0").filter((entry) => entry !== "");
  const selection = await beforeDeadline(
    collectIncludedFiles(root, entries, matcher, { deadline, signal }),
    deadline,
    signal,
  );
  stopIfQuitting(signal);
  if (selection === "late" || selection === "too-slow") throw new StepFailure(includeTooSlow);
  if (selection === "too-many" || selection === "too-large") {
    throw new StepFailure(includeTooMuch);
  }
  if (selection.files.length === 0 && selection.links === 0) {
    return "Nothing in .worktreeinclude matched an ignored file.";
  }
  return selection;
}

function filesStep(context: CreationContext, shared: Shared): CreationStepRun {
  const { home, root, signal } = context;
  return {
    id: "files",
    async run() {
      const selection = shared.included;
      if (selection === null) throw new Error("the start step chose no included files");
      if (typeof selection === "string") return selection;
      const deadline = Date.now() + includeFilesMs;
      const limit = { deadline, signal };
      const folder = shared.folder;
      if (folder === null || !(await isSafeWorktree(home, folder))) {
        throw new StepFailure(copySentence);
      }
      const { ignored: ignoredThere, unchecked } = await ignoredInWorktree(
        folder.path,
        selection.files,
        signal,
      );
      const copy = await beforeDeadline(
        copyIncludedFiles(
          root,
          folder.path,
          selection.files.filter((file) => ignoredThere.has(file)),
          limit,
        ),
        deadline,
        signal,
      );
      stopIfQuitting(signal);
      if (copy === "late" || copy === "too-slow") throw new StepFailure(includeTooSlow);
      const uncheckedSet = new Set(unchecked);
      const unignored = selection.files.filter(
        (file) => !ignoredThere.has(file) && !uncheckedSet.has(file),
      );
      const leftOut: string[] = [];
      let present = 0;
      for (const file of unignored) {
        if (await inCheckout(folder.path, file)) present += 1;
        else leftOut.push(file);
      }
      return copiedDetail(
        copy.copied,
        copy.skipped + selection.links + present,
        leftOut,
        unchecked,
      );
    },
    undo: () => Promise.resolve(true),
  };
}

function saveStep(context: CreationContext, shared: Shared): CreationStepRun {
  const { name, signal } = context;
  return {
    id: "save",
    async run() {
      stopIfQuitting(signal);
      if (shared.folder === null) throw new Error("the worktree step made no folder");
      try {
        await context.save({ id: randomUUID(), name, path: shared.folder.path, branch: name });
      } catch (error) {
        if (!(error instanceof BridgeFailure)) throw error;
        throw new StepFailure(
          error.code === "limit" ? error.message : "Satellite couldn't save the workspace list.",
        );
      }
      return null;
    },
  };
}

async function folderEntries(home: string, root: string): Promise<string[]> {
  try {
    return await readdir(join(worktreesRoot(home), projectSegment(root)));
  } catch {
    return [];
  }
}

async function refList(root: string, args: readonly string[]): Promise<string[]> {
  const run = await runGit(root, ["for-each-ref", ...args], gitReadMs);
  return run?.exitCode === 0 ? run.stdout.split("\n").filter((ref) => ref !== "") : [];
}

function leftSentence(context: CreationContext, kept: Kept): string {
  const { root, name } = context;
  const folder = `worktrees/${projectSegment(root)}/${name}`;
  const left = `Satellite left the worktree in ${folder} in the Satellite home`;
  switch (kept.kind) {
    case "unchecked":
      return `${left}, because ${uncheckedBecause(kept.why)}. The branch ${name} stays. ${uncheckedFix(kept.why, `archive ${name}`)}`;
    case "mount":
      return `${left}, because a folder from another drive is mounted at ${kept.at} inside it. The branch ${name} stays. Unmount it, then archive ${name}.`;
    case "link":
      return `${left}, because it couldn't remove the link ${kept.at} inside it. The branch ${name} stays.`;
    case "worktree":
      return `${left}, because another worktree, ${kept.at}, sits inside it. The branch ${name} stays.`;
  }
}

function branchTakenSentence(name: string, project: string): string {
  return `A branch named ${name} already exists in ${project}. Pick another name.`;
}

export async function nameTaken(
  home: string,
  root: string,
  name: string,
  project: string,
): Promise<string | null> {
  const clash = await branchClash(root, name, project);
  if (clash !== null && clash !== undefined) return clash;
  const entries = await folderEntries(home, root);
  if (!entries.some((entry) => entry.toLowerCase() === name)) return null;
  return `A folder named ${name} is already in Satellite's worktrees for ${projectSegment(root)}. Pick another name.`;
}

export function failureSentence(
  result: Extract<CreationResult, { ok: false }>,
  name: string,
  project: string,
): string {
  if (result.step === "start") return result.sentence;
  if (result.undone)
    return `${result.sentence} Satellite removed what it had made, so nothing changed.`;
  return result.left === null
    ? `${result.sentence} Satellite couldn't undo all of it. Check git worktree list and the branch ${name} in ${project}.`
    : `${result.sentence} ${result.left}`;
}

export function creationSteps(context: CreationContext): CreationStepRun[] {
  const shared: Shared = {
    oid: null,
    branchMade: false,
    folder: null,
    worktreeLeft: false,
    included: null,
  };
  return [
    startStep(context, shared),
    branchStep(context, shared),
    worktreeStep(context, shared),
    filesStep(context, shared),
    saveStep(context, shared),
  ];
}

export async function prepareWorkspace(root: string, home: string): Promise<PreparedWorkspace> {
  const heads = await refList(root, ["--format=%(refname)", "refs/heads/"]);
  const lowerHeads = heads.map((ref) => ref.toLowerCase());
  const folders = new Set((await folderEntries(home, root)).map((entry) => entry.toLowerCase()));
  const name = suggestName(
    (candidate) =>
      folders.has(candidate) ||
      lowerHeads.some((ref) => clashesWith(ref, `refs/heads/${candidate}`)),
  );
  const main = (await listWorktrees(root))?.worktrees[0];
  const mainBranch =
    main?.branch !== undefined && main.branch !== null && isBranchName(main.branch)
      ? main.branch
      : null;
  let start: StartView = { kind: "local", branch: mainBranch };
  if (main?.head === null) start = { kind: "empty" };
  else {
    const found = await defaultStart(root);
    if (found !== undefined && found.remote !== null) {
      start = { kind: "remote", remote: found.remote, branch: found.branch };
    }
  }
  const refs = await refList(root, [
    "--sort=-committerdate",
    `--count=${String(branchListLimit)}`,
    "--format=%(refname)",
    "refs/heads",
    "refs/remotes",
  ]);
  const branches = refs
    .filter((ref) => !remoteHeadPattern.test(ref) && isStartRef(ref))
    .map((ref) => ({ ref, label: label(ref) }));
  return { name, start, branches };
}
