import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { lstat, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { BrowserWindow } from "electron";
import type { ProjectView, WorkspaceView } from "../../shared/bridge-contract.ts";
import { movedBefore } from "../../shared/project-order.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import type { BridgeHandlers, BridgeOwner } from "../bridge/registry.ts";
import { isDevicePath, isInsidePath, isNetworkPath, samePath } from "../platform/paths.ts";
import { userHomeFolder } from "../platform/satellite-home.ts";
import {
  blankWorkspace,
  droppedSentences,
  readWorkspaces,
  type Adoption,
  type Drop,
  type HalfMade,
} from "../workspaces/workspace-reads.ts";
import { isOutsidePath, ownCount, projectSegment } from "../workspaces/worktree-folders.ts";
import { listWorktrees } from "../workspaces/worktree-list.ts";
import {
  createProjectsFile,
  outsideLimit,
  projectLimit,
  workspaceLimit,
  type StoredProject,
  type StoredWorkspace,
} from "./projects-file.ts";
import { answerWithin, checkRepository, folderReadMs } from "./repository-check.ts";
import { createSlots, type Slot } from "./slots.ts";

type Missing = NonNullable<ProjectView["missing"]>;

interface ProjectsOptions {
  home: string;
  chooseFolder: (window: BrowserWindow | undefined) => Promise<string | undefined>;
  window: () => BrowserWindow | undefined;
  stopSessions: (folder: string) => Promise<boolean>;
  stopProject: (projectId: string, folders: readonly string[]) => Promise<boolean>;
  recorded: (projects: readonly StoredProject[], wasRead: boolean) => void;
  forgetLook: (projectId: string) => Promise<void>;
  forgetProfile: (projectId: string) => Promise<void>;
  settleData: () => Promise<void>;
  forgetData: (projectId: string) => Promise<void>;
  patienceMs?: number;
}
interface ProjectAnswer {
  view: ProjectView;
  drops: Drop[];
  adoptions: Adoption[];
  halfMade?: HalfMade[];
  slowestMs?: number;
}
interface OpenRead {
  project: StoredProject;
  done: Promise<void>;
}
interface KnownRead {
  view: ProjectView;
  slow: boolean;
  restsUntil: number;
}
interface ProjectRead {
  project: StoredProject;
  checked: Promise<Missing | null>;
  answer: Promise<ProjectAnswer>;
}
export interface ProjectStore {
  list(): Promise<StoredProject[]>;
  project(projectId: string): Promise<StoredProject>;
  available(project: StoredProject): Promise<boolean>;
  addWorkspace(projectId: string, workspace: StoredWorkspace): Promise<void>;
  writable(): Promise<boolean>;
  removeWorkspace(projectId: string, workspaceId: string): Promise<void>;
  busy: Set<string>;
  creating: Set<string>;
  removing: Set<string>;
}
export interface Projects {
  handlers: Pick<
    BridgeHandlers,
    "projects.list" | "projects.choose" | "projects.drop" | "projects.remove" | "projects.move"
  >;
  store: ProjectStore;
  knownIds(): Promise<ReadonlySet<string> | undefined>;
  add: (folder: string) => Promise<ProjectView>;
  hold: (folder: string) => Promise<() => void>;
  flush(): Promise<void>;
}

const projectReads = 8;
const statusSlots = 8;
const folderReadSlots = 2;
const statusSlotsEach = 4;
const workspaceReadMs = 15_000;
const listPatienceMs = 250;
const slowReadMs = 1000;
const restFactor = 4;
const leastRestMs = 2000;
const saveBoundMs = 10_000;
const nameLimit = 255;
const droppedLimit = 20;
const saveFailure = "Satellite couldn't save the project list. Nothing changed.";
const workspaceSaveFailure = "Satellite couldn't save the workspace list. Nothing changed.";
const notInSatellite = "That project is not in Satellite.";
const newerFile =
  "Your projects were saved by a newer Satellite, so this one won't change them. Open that newer version to add or remove a project.";
const homeFolderWords = "Home";

let realHome: { home: string; forms: readonly string[] } | undefined;
const deviceDrop =
  "That's a Windows device path, not a folder. Drop the repository's folder instead.";
const networkDrop =
  "Network folders can't be dropped on Satellite. Use Add a project to choose this one.";

async function isFolder(path: string, inSlot: Slot): Promise<boolean> {
  return inSlot(() => stat(path)).then(
    (stats) => stats.isDirectory(),
    () => false,
  );
}

async function exists(path: string, inSlot: Slot): Promise<boolean> {
  return inSlot(() => lstat(path)).then(
    () => true,
    () => false,
  );
}

async function folderChecks(project: StoredProject, inSlot: Slot): Promise<Missing | null> {
  if (!(await isFolder(project.path, inSlot))) return "folder";
  if (!(await exists(join(project.path, ".git"), inSlot))) return "repository";
  return null;
}

function unread(project: StoredProject, missing: Missing | null, home: string): ProjectView {
  const own = project.workspaces.filter((workspace) => !isOutsidePath(home, workspace.path));
  return {
    id: project.id,
    name: shownProjectName(project.path),
    parent: parentName(project.path),
    folder: shownFolder(project.path),
    missing,
    ...(own.length === 0 ? {} : { worktrees: `worktrees/${projectSegment(project.path)}` }),
    workspaces: withFolders(project, [
      blankWorkspace("main", null, false),
      ...project.workspaces.map((workspace) =>
        blankWorkspace(workspace.id, workspace.name, isOutsidePath(home, workspace.path)),
      ),
    ]),
  };
}

function withFolders(
  project: StoredProject,
  workspaces: readonly WorkspaceView[],
  adopted: readonly { workspace: { id: string; path: string } }[] = [],
): WorkspaceView[] {
  const paths = new Map<string, string>([
    ["main", project.path],
    ...project.workspaces.map(({ id, path }): [string, string] => [id, path]),
    ...adopted.map(({ workspace }): [string, string] => [workspace.id, workspace.path]),
  ]);
  return workspaces.map((workspace) => {
    const path = paths.get(workspace.key);
    return path === undefined ? workspace : { ...workspace, folder: shownFolder(path) };
  });
}

function asUnread(workspace: WorkspaceView): WorkspaceView {
  return { ...workspace, unread: true };
}

function direct<T>(work: () => Promise<T>): Promise<T> {
  return work();
}

function stillHas(name: string, count: number): string {
  return count === 1
    ? `${name} still has 1 workspace. Archive it first, then remove the project.`
    : `${name} still has ${String(count)} workspaces. Archive them first, then remove the project.`;
}

async function liveWorkspaces(project: StoredProject, home: string): Promise<number> {
  const own = project.workspaces.filter((record) => !isOutsidePath(home, record.path));
  const listed = await listWorktrees(project.path).catch(() => undefined);
  if (listed?.separator !== "\0") return own.length;
  return own.filter((record) =>
    listed.worktrees.some((worktree) => !worktree.prunable && samePath(worktree.path, record.path)),
  ).length;
}

function realOrSame(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
}

function homeForms(home: string): readonly string[] {
  if (realHome?.home !== home) {
    realHome = { home, forms: [home, realOrSame(home)] };
  }
  return realHome.forms;
}

function isHomeFolder(path: string, home: string): boolean {
  return homeForms(home).some((form) => samePath(path, form));
}

export function shownProjectName(path: string, home = userHomeFolder()): string {
  return isHomeFolder(path, home) ? homeFolderWords : projectName(path);
}

export function parentName(path: string, home = userHomeFolder()): string {
  const parent = dirname(path);
  return isHomeFolder(parent, home) ? homeFolderWords : projectName(parent);
}

export function shownFolder(path: string, home = userHomeFolder()): string {
  const below: string[] = [];
  let folder = path;
  while (!isHomeFolder(folder, home)) {
    const parent = dirname(folder);
    if (parent === folder) return path;
    below.unshift(basename(folder));
    folder = parent;
  }
  return join("~", ...below);
}

export function projectName(path: string): string {
  return (basename(path) || path).slice(0, nameLimit);
}

export function workspaceLimitSentence(project: string): string {
  return `${project} has 20 workspaces, as many as Satellite holds. Archive one, then make this one.`;
}

function unconfirmedStop(project: string): string {
  return `Satellite can't confirm that every session and terminal in ${project} ended, so it stays in Satellite. Try again, and restart your computer if this stays.`;
}

export function createProjects({
  home,
  chooseFolder,
  window,
  stopSessions,
  stopProject,
  recorded,
  forgetLook,
  forgetProfile,
  settleData,
  forgetData,
  patienceMs = listPatienceMs,
}: ProjectsOptions): Projects {
  const file = createProjectsFile(home);
  let projects: StoredProject[] | undefined;
  let noticeGiven = false;
  let choosing = false;
  let adding = false;
  const held = new Set<string>();
  let changing: Promise<unknown> = Promise.resolve();
  const openReads = new Map<string, OpenRead>();
  let round = new Set<OpenRead>();
  const knownReads = new Map<string, KnownRead>();
  const owedReads = new Set<string>();
  const waitingPages = new Set<BridgeOwner>();
  let telling: NodeJS.Timeout | undefined;
  let untold: string[] = [];
  const inReadSlot = createSlots(projectReads);
  const pendingReads = new Map<string, ProjectRead>();
  const inHungSlot = createSlots(folderReadSlots);
  const inStatusSlot = createSlots(statusSlots);
  const timedOut = new Set<string>();
  const busy = new Set<string>();
  const creating = new Set<string>();
  const removing = new Set<string>();
  const toldHalfMade = new Set<string>();
  const startRead = (project: StoredProject): ProjectRead => {
    const checked = folderChecks(project, timedOut.has(project.id) ? inHungSlot : direct);
    const answer = checked.then(async (missing): Promise<ProjectAnswer> => {
      if (missing !== null)
        return { view: unread(project, missing, home), drops: [], adoptions: [] };
      const name = projectName(project.path);
      const inOwnSlot = createSlots(statusSlotsEach);
      const inSharedSlot: Slot = (work) => inOwnSlot(() => inStatusSlot(work));
      const read = await readWorkspaces(project, name, busy, inSharedSlot, {
        home,
        blocked: () => creating.has(project.id),
      });
      return {
        view: {
          ...unread(project, null, home),
          workspaces: withFolders(project, read.workspaces, read.adoptions),
        },
        drops: read.drops,
        adoptions: read.adoptions,
        halfMade: read.halfMade,
        slowestMs: read.slowestMs,
      };
    });
    const read = { project, checked, answer };
    pendingReads.set(project.id, read);
    const settle = () => {
      if (pendingReads.get(project.id) === read) pendingReads.delete(project.id);
    };
    answer.then(settle, settle);
    return read;
  };
  const checkedWithin = async (project: StoredProject) => {
    const read = pendingReads.get(project.id) ?? startRead(project);
    const checked = await answerWithin(read.checked, folderReadMs);
    if (checked === "late") timedOut.add(project.id);
    else timedOut.delete(project.id);
    return { read, checked };
  };
  const latestAnswer = async (
    project: StoredProject,
    started: ProjectRead,
  ): Promise<ProjectAnswer> => {
    let read = started;
    while (read.project !== project) {
      await read.answer;
      read = pendingReads.get(project.id) ?? startRead(project);
    }
    return read.answer;
  };
  const projectAnswer = async (project: StoredProject): Promise<ProjectAnswer> => {
    const { read, checked } = await checkedWithin(project);
    if (checked === "late")
      return { view: unread(project, "folder", home), drops: [], adoptions: [] };
    const answer = await answerWithin(latestAnswer(project, read), workspaceReadMs);
    if (answer !== "late") return answer;
    const view = unread(project, checked, home);
    return {
      view: { ...view, workspaces: view.workspaces.map(asUnread) },
      drops: [],
      adoptions: [],
      slowestMs: workspaceReadMs,
    };
  };
  const current = async () => {
    const loaded = await file.load();
    if (projects === undefined) {
      projects = [...loaded.projects];
      recorded(projects, loaded.read);
    }
    return projects;
  };
  const replace = (
    change: (list: StoredProject[]) => StoredProject[],
    failure: string = saveFailure,
  ) => {
    const run = changing.then(async () => {
      const list = await current();
      const { newer, read } = await file.load();
      if (newer) throw new BridgeFailure("refused", newerFile);
      const next = change(list);
      try {
        if ((await answerWithin(file.save(next), saveBoundMs)) === "late") {
          file.save(list).catch(() => undefined);
          throw new Error(`projects.json took longer than ${String(saveBoundMs)} ms to save`);
        }
      } catch (error) {
        console.error("Satellite could not write projects.json", error);
        throw new BridgeFailure("failed", failure);
      }
      projects = next;
      recorded(projects, read);
    });
    changing = run.catch(() => undefined);
    return run;
  };
  const changeWorkspaces = (
    projectId: string,
    change: (project: StoredProject) => StoredWorkspace[],
  ) =>
    replace(
      (latest) =>
        latest.map((project) =>
          project.id === projectId ? { ...project, workspaces: change(project) } : project,
        ),
      workspaceSaveFailure,
    );
  const forget = async (drops: readonly Drop[]): Promise<Drop[]> => {
    if (drops.length === 0 || !(await file.load()).writable) return [];
    let forgotten: Drop[] = [];
    let folders: string[] = [];
    try {
      await replace((latest) => {
        const stored = new Set(
          latest.flatMap((project) => project.workspaces.map((workspace) => workspace.id)),
        );
        forgotten = drops.filter(
          (drop) => stored.has(drop.workspaceId) && !busy.has(drop.workspaceId),
        );
        const ids = new Set(forgotten.map((drop) => drop.workspaceId));
        folders = latest.flatMap((project) =>
          project.workspaces.filter((workspace) => ids.has(workspace.id)).map(({ path }) => path),
        );
        return latest.map((project) => {
          const kept = project.workspaces.filter((workspace) => !ids.has(workspace.id));
          return kept.length === project.workspaces.length
            ? project
            : { ...project, workspaces: kept };
        });
      });
    } catch {
      return [];
    }
    for (const folder of folders) {
      stopSessions(folder).catch((error: unknown) => {
        console.error("The sessions of a dropped workspace could not be stopped", error);
      });
    }
    return forgotten;
  };
  const adopt = async (adoptions: readonly Adoption[]): Promise<Set<string>> => {
    const kept = new Set<string>();
    if (adoptions.length === 0 || !(await file.load()).writable) return kept;
    try {
      await replace((latest) => {
        kept.clear();
        const paths = latest.flatMap((project) => [
          project.path,
          ...project.workspaces.map((workspace) => workspace.path),
        ]);
        const isNew = (path: string) => {
          if (paths.some((known) => samePath(known, path))) return false;
          paths.push(path);
          return true;
        };
        return latest.map((project) => {
          if (creating.has(project.id)) return project;
          const fresh = adoptions
            .filter(({ projectId, workspace }) => projectId === project.id && isNew(workspace.path))
            .map(({ workspace }) => workspace);
          const own = ownCount(home, project.workspaces);
          const outside = project.workspaces.length - own;
          const added = [
            ...fresh
              .filter((workspace) => !isOutsidePath(home, workspace.path))
              .slice(0, Math.max(0, workspaceLimit - own)),
            ...fresh
              .filter((workspace) => isOutsidePath(home, workspace.path))
              .slice(0, Math.max(0, outsideLimit - outside)),
          ];
          for (const workspace of added) kept.add(workspace.id);
          return added.length === 0
            ? project
            : { ...project, workspaces: [...project.workspaces, ...added] };
        });
      });
    } catch {
      kept.clear();
    }
    return kept;
  };
  const keep = async (project: StoredProject, read: OpenRead) => {
    if (openReads.get(project.id) !== read) return;
    const began = performance.now();
    const answer = await projectAnswer(project);
    const tookMs = performance.now() - began;
    if (openReads.get(project.id) !== read) return;
    const forgotten = await forget(answer.drops);
    await adopt(answer.adoptions);
    const halfMade = (answer.halfMade ?? []).filter(({ path }) => !toldHalfMade.has(path));
    for (const { path } of halfMade) toldHalfMade.add(path);
    untold.push(...droppedSentences(forgotten), ...halfMade.map(({ sentence }) => sentence));
    const slow = (answer.slowestMs ?? 0) > slowReadMs;
    const restMs = slow ? restFactor * tookMs : leastRestMs;
    const before = knownReads.get(project.id)?.view;
    const known = before?.missing === null ? before.workspaces : [];
    const workspaces = answer.view.workspaces.map((workspace) =>
      workspace.unread === true
        ? (known.find(({ key }) => key === workspace.key) ?? workspace)
        : workspace,
    );
    const view = { ...answer.view, workspaces };
    knownReads.set(project.id, { view, slow, restsUntil: performance.now() + restMs });
  };
  const tell = () => {
    telling ??= setTimeout(() => {
      telling = undefined;
      const pages = [...waitingPages];
      waitingPages.clear();
      for (const page of pages) page.emit("projects.read", {});
    }, patienceMs);
  };
  const openRead = (project: StoredProject): Promise<void> => {
    const opened = openReads.get(project.id);
    if (opened?.project === project) return opened.done;
    const read: OpenRead = { project, done: Promise.resolve() };
    openReads.set(project.id, read);
    read.done = inReadSlot(() => keep(project, read))
      .catch((error: unknown) => {
        console.error("Satellite could not read a project", error);
      })
      .finally(() => {
        round.delete(read);
        if (openReads.get(project.id) === read) openReads.delete(project.id);
        if (waitingPages.size > 0) tell();
      });
    return read.done;
  };
  const restOf = (id: string) => (knownReads.get(id)?.restsUntil ?? 0) - performance.now();
  const readOnceRested = async (id: string) => {
    if (owedReads.has(id)) return;
    owedReads.add(id);
    while (openReads.has(id) || restOf(id) > 0) {
      await openReads.get(id)?.done;
      await delay(Math.max(0, restOf(id)));
    }
    owedReads.delete(id);
    const project = (await current()).find((candidate) => candidate.id === id);
    if (project !== undefined) await openRead(project);
  };
  const readChanged = (project: StoredProject): Promise<void> => {
    const { id } = project;
    const resting = restOf(id) > 0;
    const owed = openReads.has(id) || resting;
    const read =
      resting && knownReads.get(id)?.slow === true ? Promise.resolve() : openRead(project);
    if (owed) {
      readOnceRested(id).catch((error: unknown) => {
        console.error("Satellite could not read a changed project again", error);
      });
    }
    return read;
  };
  const shown = (project: StoredProject): ProjectView => {
    const known = knownReads.get(project.id)?.view;
    const blank = unread(project, known?.missing ?? null, home);
    const read = new Map(known?.workspaces.map((workspace) => [workspace.key, workspace]));
    return {
      ...blank,
      workspaces: blank.workspaces.map(
        (workspace) => read.get(workspace.key) ?? asUnread(workspace),
      ),
    };
  };
  const refuseWhileCreating = (project: StoredProject) => {
    if (!creating.has(project.id)) return;
    throw new BridgeFailure(
      "refused",
      `Satellite is still making a workspace in ${projectName(project.path)}. Try again when it's done.`,
    );
  };
  const store: ProjectStore = {
    busy,
    creating,
    removing,
    available: async (project) => (await checkedWithin(project)).checked === null,
    writable: async () => (await file.load()).writable,
    list: current,
    async project(projectId) {
      const found = (await current()).find((project) => project.id === projectId);
      if (found === undefined) throw new BridgeFailure("not-found", notInSatellite);
      return found;
    },
    async addWorkspace(projectId, workspace) {
      await store.project(projectId);
      await replace((latest) => {
        if (latest.some((project) => samePath(project.path, workspace.path))) {
          throw new BridgeFailure("failed", workspaceSaveFailure);
        }
        const withoutStale = latest.map((project) => {
          const kept = project.workspaces.filter(
            (stored) => !samePath(stored.path, workspace.path),
          );
          return kept.length === project.workspaces.length
            ? project
            : { ...project, workspaces: kept };
        });
        return withoutStale.map((project) => {
          if (project.id !== projectId) return project;
          if (ownCount(home, project.workspaces) >= workspaceLimit) {
            throw new BridgeFailure("limit", workspaceLimitSentence(projectName(project.path)));
          }
          return { ...project, workspaces: [...project.workspaces, workspace] };
        });
      }, workspaceSaveFailure);
    },
    removeWorkspace: (projectId, workspaceId) =>
      changeWorkspaces(projectId, (project) =>
        project.workspaces.filter((workspace) => workspace.id !== workspaceId),
      ),
  };
  const add = async (folder: string) => {
    const checked = await checkRepository(folder, home);
    if (!checked.ok) throw new BridgeFailure("refused", checked.refusal);
    if (
      [...held].some((path) => samePath(path, checked.root) || isInsidePath(path, checked.root))
    ) {
      throw new BridgeFailure(
        "refused",
        `A clone may still be writing to ${projectName(checked.root)}. Try again once it ends.`,
      );
    }
    const list = await current();
    if (list.some((project) => samePath(project.path, checked.root))) {
      throw new BridgeFailure("refused", `${projectName(checked.root)} is already in Satellite.`);
    }
    if (list.length >= projectLimit) {
      throw new BridgeFailure(
        "limit",
        "Satellite holds up to 200 projects. Remove one, then add this one.",
      );
    }
    const project = { id: randomUUID(), path: checked.root, workspaces: [] };
    await replace((latest) => [...latest, project]);
    await answerWithin(openRead(project), patienceMs);
    return shown((await current()).find(({ id }) => id === project.id) ?? project);
  };
  const remove = async ({ id, path }: StoredProject): Promise<number> => {
    const name = projectName(path);
    const ownOf = (project: StoredProject) => ownCount(home, project.workspaces);
    const checking = await store.project(id);
    const count = ownOf(checking);
    if (count > 0 && (await checkedWithin(checking)).checked === null) {
      const live = await liveWorkspaces(checking, home);
      if (live > 0) throw new BridgeFailure("refused", stillHas(name, live));
    }
    const { workspaces } = await store.project(id);
    const folders = [path, ...workspaces.map((workspace) => workspace.path)];
    if (!(await stopProject(id, folders))) {
      throw new BridgeFailure("refused", unconfirmedStop(name));
    }
    await settleData();
    let forgotWorkspaces = 0;
    await replace((latest) => {
      const project = latest.find((candidate) => candidate.id === id);
      if (project !== undefined) {
        if (ownOf(project) > count) {
          throw new BridgeFailure("refused", stillHas(name, ownOf(project)));
        }
        forgotWorkspaces = ownOf(project);
      }
      return latest.filter((candidate) => candidate.id !== id);
    }, `Satellite couldn't save the project list, so ${name} stays. Anything running there has stopped.`);
    const read = openReads.get(id);
    if (read !== undefined) round.delete(read);
    openReads.delete(id);
    if (waitingPages.size > 0) tell();
    knownReads.delete(id);
    await forgetLook(id).catch((error: unknown) => {
      console.error("Satellite could not forget a removed project's look", error);
    });
    await forgetProfile(id).catch((error: unknown) => {
      console.error("Satellite could not forget a removed project's profile", error);
    });
    await forgetData(id).catch((error: unknown) => {
      console.error("Satellite could not move a removed project's extension data", error);
    });
    return forgotWorkspaces;
  };
  const addOne = async (folder: string) => {
    if (adding) throw new BridgeFailure("refused", "Satellite is still adding the last folder.");
    adding = true;
    try {
      return await add(folder);
    } finally {
      adding = false;
    }
  };
  return {
    flush: () => file.flush(),
    store,
    async knownIds() {
      if (!(await file.load()).read) return undefined;
      return new Set((await current()).map(({ id }) => id));
    },
    add: addOne,
    hold: async (folder) => {
      if ([...held].some((path) => samePath(path, folder))) {
        throw new BridgeFailure(
          "refused",
          `An earlier clone may still be writing to ${shownFolder(folder)}. Try again once it ends.`,
        );
      }
      held.add(folder);
      const list = await current().catch((error: unknown) => {
        held.delete(folder);
        throw error;
      });
      const owner = list.find(({ path, workspaces }) =>
        [path, ...workspaces.map((workspace) => workspace.path)].some((one) =>
          samePath(one, folder),
        ),
      );
      if (owner !== undefined) {
        held.delete(folder);
        throw new BridgeFailure(
          "refused",
          `${shownFolder(folder)} already belongs to ${projectName(owner.path)} in Satellite. Choose another folder.`,
        );
      }
      return () => {
        held.delete(folder);
      };
    },
    handlers: {
      "projects.list": async ({ only }, owner) => {
        const { notice } = await file.load();
        const stored = await current();
        const reads =
          only === undefined
            ? stored.map(openRead)
            : stored.filter(({ id }) => only.includes(id)).map(readChanged);
        if (only === undefined) round = new Set(openReads.values());
        await answerWithin(Promise.all(reads), patienceMs);
        const list = await current();
        const reading = round.size > 0;
        if (reading || openReads.size > 0 || owedReads.size > 0) waitingPages.add(owner);
        const dropped = untold.slice(0, droppedLimit);
        untold = [];
        const shownNotice = noticeGiven ? null : notice;
        noticeGiven = true;
        return { projects: list.map(shown), reading, dropped, notice: shownNotice };
      },
      "projects.choose": async () => {
        if (choosing) throw new BridgeFailure("refused", "The folder dialog is already open.");
        choosing = true;
        let folder: string | undefined;
        try {
          folder = await chooseFolder(window());
        } finally {
          choosing = false;
        }
        if (folder === undefined) return { outcome: "canceled" };
        return { outcome: "added", project: await addOne(folder) };
      },
      "projects.drop": async ({ path }) => {
        if (isDevicePath(path)) throw new BridgeFailure("refused", deviceDrop);
        if (isNetworkPath(path)) throw new BridgeFailure("refused", networkDrop);
        return { project: await addOne(path) };
      },
      "projects.remove": async ({ projectId }) => {
        const removed = await store.project(projectId);
        refuseWhileCreating(removed);
        if (removing.has(projectId)) {
          throw new BridgeFailure(
            "refused",
            `Satellite is already removing ${projectName(removed.path)}.`,
          );
        }
        removing.add(projectId);
        try {
          return { forgotWorkspaces: await remove(removed) };
        } finally {
          removing.delete(projectId);
        }
      },
      "projects.move": async ({ projectId, before }) => {
        await replace((latest) => {
          const moved = movedBefore(latest, projectId, before);
          if (moved === undefined) throw new BridgeFailure("not-found", notInSatellite);
          return moved;
        });
        return {};
      },
    },
  };
}
