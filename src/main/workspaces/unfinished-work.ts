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
const ownNames = ["MERGE_AUTOSTASH", "CHERRY_PICK_HEAD", "REVERT_HEAD"];
const ownRefs = ["--glob=refs/bisect", "--glob=refs/worktree", "--glob=refs/rewritten"];
const keptElsewhere = ["--not", "HEAD", "--branches", "--remotes", "--tags", "--"];
const commitId = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const fileLimit = 4096;

async function commitsIn(path: string): Promise<string[] | undefined> {
  try {
    const handle = await open(path, constants.O_RDONLY | noFollow | nonBlocking);
    try {
      const text = (await readUpTo(handle, fileLimit)).toString("utf8");
      const ids = text.split(/\s+/).filter((id) => id !== "");
      return ids.every((id) => commitId.test(id)) ? ids : undefined;
    } finally {
      await handle.close();
    }
  } catch (error) {
    return isMissing(error) ? [] : undefined;
  }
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
  for (const file of commitFiles) {
    const commits = await commitsIn(join(gitFolder, file));
    if (commits === undefined) return undefined;
    ids.push(...commits);
  }
  const run = await runGit(
    folder,
    ["rev-list", "--ignore-missing", "--count", ...ids, ...ownNames, ...ownRefs, ...keptElsewhere],
    gitReadMs,
  );
  const count = run?.exitCode === 0 ? parseCount(run.stdout) : null;
  return count === null ? undefined : count > 0;
}
