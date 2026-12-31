import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { z } from "zod";
import type { StoredProject } from "../../main/projects/projects-file.ts";
import type { ProjectStore } from "../../main/projects/project-list.ts";
import { createSlots } from "../../main/projects/slots.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import { runGit } from "../../main/workspaces/git-command.ts";
import { readWorkspaces } from "../../main/workspaces/workspace-reads.ts";
import type { WorkspaceFolder } from "../../main/workspaces/worktree-nesting.ts";
import { listWorktrees } from "../../main/workspaces/worktree-list.ts";
import { bridgeLimits, type WorkspaceView } from "../../shared/bridge-contract.ts";
import { copyVariables, setupChars, type CopyVariable } from "../../shared/cloud-choices.ts";
import { deckId, isDeck } from "../../shared/deck.ts";
import { githubRepository } from "../../shared/extensions/official.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { shownWorktreeName } from "../../shared/workspace-name.ts";
import { copyId, problemChars, unpushedNames, type CopyReport } from "../kit-calls.ts";
import { kitHome, projectFolder, readExisting, readJson, writeJson } from "./kit-folders.ts";
import { submodulesHoldWork } from "./kit-submodules.ts";

export type CopyRecord = z.output<typeof copyRecord>;

const copyRecord = z.object({
  copy: copyId,
  repository: githubRepository.nullable(),
  setup: z.string().max(setupChars),
  step: z.enum(["github", "clone", "setup", "ready", "failed"]),
  setupState: z.enum(["none", "running", "done", "failed"]),
  problem: z.string().max(problemChars).nullable(),
});
export const recordFile = join(kitHome, "copy.json");
export const variablesFile = join(kitHome, "variables.json");
const nameChars = 255;
const gitMs = 30_000;
const submodulesMs = 10_000;
const detachedName = "detached";
const inSlot = createSlots(4);

export function readRecord(): Promise<CopyRecord | undefined> {
  return readExisting(recordFile, copyRecord);
}

export function writeRecord(record: CopyRecord): Promise<void> {
  return writeJson(recordFile, record);
}

export async function readVariables(): Promise<CopyVariable[]> {
  return (await readJson(variablesFile, copyVariables)) ?? [];
}

export function folderKey(path: string): string {
  const hash = createHash("sha256").update(path).digest("hex");
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `8${hash.slice(13, 16)}`,
    `a${hash.slice(17, 20)}`,
    hash.slice(20, 32),
  ].join("-");
}

async function linkedFolder(record: string): Promise<string[]> {
  const read = (name: string) =>
    readFile(join(record, name), "utf8").then(
      (text) => text.trimEnd(),
      () => "",
    );
  const [link, locked] = await Promise.all([read("gitdir"), read("locked")]);
  const isMade = basename(link) === ".git" && locked !== "initializing";
  if (!isMade || !existsSync(resolve(record, link))) return [];
  const folder = dirname(link);
  return [isAbsolute(link) ? folder : await realpath(resolve(record, folder))];
}

async function linkedFolders(path: string): Promise<string[]> {
  const records = join(path, ".git", "worktrees");
  const names = await readdir(records).catch(() => []);
  const found = await Promise.all(
    names.map((name) => linkedFolder(join(records, name)).catch(() => [])),
  );
  return found.flat().toSorted();
}

async function worktreesOf(path: string): Promise<{ path: string; branch: string }[]> {
  const listed = await listWorktrees(path);
  if (listed === undefined) {
    return (await linkedFolders(path)).map((folder) => ({ path: folder, branch: detachedName }));
  }
  return listed.worktrees
    .slice(1)
    .filter(({ prunable, initializing }) => !prunable && !initializing)
    .map(({ path: folder, branch }) => ({ path: folder, branch: branch ?? detachedName }));
}

export async function storedProject(record: CopyRecord): Promise<StoredProject> {
  const path = projectFolder(record.repository);
  const id = record.repository === null ? deckId : record.copy;
  if (record.repository === null) return { id, path, workspaces: [] };
  const workspaces = (await worktreesOf(path))
    .slice(0, bridgeLimits.outsideWorktreesPerProject)
    .map(({ path: folder, branch }) => ({
      id: folderKey(folder),
      name: shownWorktreeName(basename(folder)),
      path: folder,
      branch,
    }));
  return { id, path, workspaces };
}

export function foldersOf(project: StoredProject): WorkspaceFolder[] {
  return [
    { key: "main", path: project.path },
    ...project.workspaces.map(({ id, path }) => ({ key: id, path })),
  ];
}

export async function workspaceViews(project: StoredProject): Promise<WorkspaceView[]> {
  if (isDeck(project.id)) {
    return [
      {
        key: "main",
        name: null,
        branch: null,
        ahead: null,
        behind: null,
        changed: null,
        outside: false,
        inside: null,
        folder: project.path,
      },
    ];
  }
  const rule = { home: kitHome, blocked: () => true };
  const { workspaces } = await readWorkspaces(
    project,
    basename(project.path),
    new Set(),
    inSlot,
    rule,
  );
  const folders = new Map(foldersOf(project).map(({ key, path }) => [key, path]));
  return workspaces.map((view) => ({ ...view, folder: folders.get(view.key) ?? "" }));
}

async function lines(folder: string, ...args: string[]): Promise<string[]> {
  const result = await runGit(folder, args, gitMs);
  if (result?.exitCode !== 0) throw new Error("Git couldn't say what isn't pushed.");
  return result.stdout.split("\n").filter((line) => line !== "");
}

async function findUnpushed(
  project: StoredProject,
  views: readonly WorkspaceView[],
): Promise<NonNullable<CopyReport["unpushed"]>> {
  const only = ["--not", "--remotes"];
  const tips = await lines(
    project.path,
    ...[
      "log",
      "--no-show-signature",
      "--branches",
      ...only,
      "--simplify-by-decoration",
      "--decorate=full",
    ],
    ...["--decorate-refs=refs/heads/", "--format=%D"],
  );
  const branches = tips.flatMap((line) =>
    line.split(", ").flatMap((ref) => /refs\/heads\/(.+)$/.exec(ref)?.[1] ?? []),
  );
  const listed = await listWorktrees(project.path);
  if (listed === undefined) throw new Error("Git couldn't list the worktrees.");
  const detached = await Promise.all(
    listed.worktrees.map(async ({ path, head, branch }) => {
      if (branch !== null || head === null) return [];
      const ahead = await lines(project.path, "rev-list", "-n1", head, ...only, "--branches");
      return ahead.length === 0 ? [] : [basename(path)];
    }),
  );
  const folders = new Map(foldersOf(project).map(({ key, path }) => [key, path]));
  const read = new Set(views.map(({ key }) => folders.get(key)));
  const unread = listed.worktrees
    .slice(1)
    .filter(({ path, prunable }) => !read.has(path) && !(prunable && !existsSync(path)))
    .map(({ path, branch }) => branch ?? basename(path));
  const until = Date.now() + submodulesMs;
  const changed = await Promise.all(
    views.map(async ({ key, branch, changed: count }) => {
      const folder = folders.get(key) ?? project.path;
      const holds = count !== 0 || (await submodulesHoldWork(folder, until).catch(() => true));
      return holds ? [branch ?? basename(folder)] : [];
    }),
  );
  const stashed =
    (await lines(project.path, "stash", "list", "--no-show-signature")).length > 0
      ? ["git-stash"]
      : [];
  const names = [
    ...new Set([...branches, ...detached.flat(), ...changed.flat(), ...unread, ...stashed]),
  ]
    .map((name) => visibleText(name).trim().replace(/\s+/g, "-").slice(0, nameChars))
    .map((name) => name || "folder");
  return {
    names: names.slice(0, unpushedNames),
    more: Math.max(0, names.length - unpushedNames),
  };
}

export async function unpushedWork(
  project: StoredProject,
  views: readonly WorkspaceView[],
): Promise<CopyReport["unpushed"]> {
  if (isDeck(project.id)) return { names: [], more: 0 };
  return findUnpushed(project, views).catch(() => null);
}

export function kitStore(project: StoredProject): ProjectStore {
  const refuse = () => Promise.reject(new BridgeFailure("refused", "A cloud copy can't do that."));
  return {
    list: () => Promise.resolve([project]),
    project: (id) =>
      id === project.id
        ? Promise.resolve(project)
        : Promise.reject(new BridgeFailure("not-found", "That project is not in this copy.")),
    available: () => Promise.resolve(true),
    writable: () => Promise.resolve(false),
    addWorkspace: refuse,
    removeWorkspace: refuse,
    busy: new Set(),
    creating: new Set(),
    removing: new Set(),
  };
}
