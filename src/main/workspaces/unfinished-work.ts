import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { join } from "node:path";
import { isMissing, noFollow, nonBlocking, readUpTo } from "../platform/file-system.ts";
import { parseCount } from "./branch-tracking.ts";
import { gitReadMs, runGit } from "./git-command.ts";

const commitFiles = [
  "MERGE_HEAD",
  "rebase-merge/autostash",
  "rebase-merge/orig-head",
  "rebase-apply/autostash",
  "rebase-apply/orig-head",
];
const waitingFiles = ["sequencer/todo", "rebase-merge/git-rebase-todo"];
const ownNames = ["MERGE_AUTOSTASH", "CHERRY_PICK_HEAD", "REVERT_HEAD"];
const ownRefs = ["--glob=refs/bisect", "--glob=refs/worktree", "--glob=refs/rewritten"];
const keptElsewhere = ["--not", "HEAD", "--branches", "--remotes", "--tags", "--"];
const commitId = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const waitingCommit =
  /^(?:pick|p|edit|e|reword|r|squash|s|fixup|f|merge|m|revert)[ \t]+(?:-[Cc][ \t]+)?([0-9a-f]{4,64})(?=\s|$)/gm;
const fileLimit = 4096;
const waitingLimit = 4 * 1024 * 1024;

async function textOf(path: string, limit: number): Promise<string | undefined> {
  try {
    const handle = await open(path, constants.O_RDONLY | noFollow | nonBlocking);
    try {
      const bytes = await readUpTo(handle, limit);
      return bytes.length > limit ? undefined : bytes.toString("utf8");
    } finally {
      await handle.close();
    }
  } catch (error) {
    return isMissing(error) ? "" : undefined;
  }
}

async function commitsIn(path: string): Promise<string[] | undefined> {
  const ids = (await textOf(path, fileLimit))?.split(/\s+/).filter((id) => id !== "");
  return ids?.every((id) => commitId.test(id)) === true ? ids : undefined;
}

async function commitsWaitingIn(path: string): Promise<string[] | undefined> {
  const text = await textOf(path, waitingLimit);
  return text === undefined
    ? undefined
    : [...text.matchAll(waitingCommit)].flatMap(([, id]) => id ?? []);
}

async function appliesPatches(gitFolder: string): Promise<boolean | undefined> {
  return lstat(join(gitFolder, "rebase-apply", "applying")).then(
    () => true,
    (error: unknown) => (isMissing(error) ? false : undefined),
  );
}

export async function holdsUnfinishedWork(folder: string): Promise<boolean | undefined> {
  const found = await runGit(folder, ["rev-parse", "--absolute-git-dir"], gitReadMs);
  const gitFolder = found?.exitCode === 0 ? found.stdout.replace(/\r?\n$/, "") : "";
  if (gitFolder === "" || gitFolder.includes("\n")) return undefined;
  const applying = await appliesPatches(gitFolder);
  if (applying !== false) return applying;
  const ids: string[] = [];
  for (const [files, read] of [
    [commitFiles, commitsIn],
    [waitingFiles, commitsWaitingIn],
  ] as const) {
    for (const file of files) {
      const commits = await read(join(gitFolder, file));
      if (commits === undefined) return undefined;
      for (const id of commits) ids.push(id);
    }
  }
  const run = await runGit(
    folder,
    [
      "rev-list",
      "--ignore-missing",
      "--count",
      "--stdin",
      ...ownNames,
      ...ownRefs,
      ...keptElsewhere,
    ],
    gitReadMs,
    undefined,
    { input: ids.map((id) => `${id}\n`).join("") },
  );
  const count = run?.exitCode === 0 ? parseCount(run.stdout) : null;
  return count === null ? undefined : count > 0;
}
