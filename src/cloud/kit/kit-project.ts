import { createHash } from "node:crypto";
import { basename, join } from "node:path";
import { z } from "zod";
import type { StoredProject } from "../../main/projects/projects-file.ts";
import type { ProjectStore } from "../../main/projects/project-list.ts";
import { createSlots } from "../../main/projects/slots.ts";
import { BridgeFailure } from "../../main/bridge/registry.ts";
import { hasRemote, countUnpushed } from "../../main/workspaces/branch-tracking.ts";
import { readWorkspaces } from "../../main/workspaces/workspace-reads.ts";
import type { WorkspaceFolder } from "../../main/workspaces/worktree-nesting.ts";
import { listWorktrees } from "../../main/workspaces/worktree-list.ts";
import { bridgeLimits, type WorkspaceView } from "../../shared/bridge-contract.ts";
import { deckId, isDeck } from "../../shared/deck.ts";
import { githubRepository } from "../../shared/extensions/official.ts";
import { isBranchName, shownWorktreeName } from "../../shared/workspace-name.ts";
import { copyId } from "../kit-calls.ts";
import { kitHome, projectFolder, readJson, writeJson } from "./kit-folders.ts";

export type CopyRecord = z.output<typeof copyRecord>;

const copyRecord = z.object({
  copy: copyId,
  repository: githubRepository.nullable(),
  setup: z.string().max(2000),
  step: z.enum(["github", "clone", "setup", "ready", "failed"]),
  setupState: z.enum(["none", "running", "done", "failed"]),
});
export const recordFile = join(kitHome, "copy.json");
const inSlot = createSlots(4);

export function readRecord(): Promise<CopyRecord | undefined> {
  return readJson(recordFile, copyRecord);
}

export function writeRecord(record: CopyRecord): Promise<void> {
  return writeJson(recordFile, record);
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

export async function storedProject(record: CopyRecord): Promise<StoredProject> {
  const path = projectFolder(record.repository);
  const id = record.repository === null ? deckId : record.copy;
  if (record.repository === null) return { id, path, workspaces: [] };
  const listed = await listWorktrees(path);
  const limit = bridgeLimits.outsideWorktreesPerProject;
  const workspaces = (listed?.worktrees.slice(1) ?? [])
    .flatMap(({ path: folder, branch, prunable, initializing }) =>
      prunable || initializing || branch === null || !isBranchName(branch)
        ? []
        : [
            {
              id: folderKey(folder),
              name: shownWorktreeName(basename(folder)),
              path: folder,
              branch,
            },
          ],
    )
    .slice(0, limit);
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

export async function unpushedBranches(
  project: StoredProject,
  views: readonly WorkspaceView[],
): Promise<string[]> {
  if (isDeck(project.id)) return [];
  const remote = await hasRemote(project.path);
  const branches = [...new Set(views.flatMap(({ branch }) => branch ?? []))];
  const counted = await Promise.all(
    branches.map(async (branch) => {
      const changed = views.some((view) => view.branch === branch && (view.changed ?? 0) > 0);
      const count = remote === true ? await countUnpushed(project.path, branch) : 1;
      return changed || count === null || count > 0 ? [branch] : [];
    }),
  );
  return counted.flat().slice(0, bridgeLimits.workspacesPerProject);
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
