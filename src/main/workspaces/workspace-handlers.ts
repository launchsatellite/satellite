import type { BridgeResponse, StartChoice, WorkspaceRef } from "../../shared/bridge-contract.ts";
import { BridgeFailure, type BridgeHandlers, type BridgeOwner } from "../bridge/registry.ts";
import {
  projectName,
  workspaceLimitSentence,
  type ProjectStore,
} from "../projects/project-list.ts";
import {
  workspaceLimit,
  type StoredProject,
  type StoredWorkspace,
} from "../projects/projects-file.ts";
import { copyText } from "../platform/clipboard.ts";
import { emptyOverlay, type Overlay } from "../profiles/profile-environment.ts";
import { answerWithin } from "../projects/repository-check.ts";
import { recordedFolder, sessionFolder } from "../sessions/session-folder.ts";
import type { WorkspaceSessions } from "../terminal/terminal-sessions.ts";
import { branchToCopy } from "./branch-copy.ts";
import { creationSteps, failureSentence, nameTaken, prepareWorkspace } from "./create-steps.ts";
import { archiveWorkspace, inspectWorkspace } from "./workspace-archive.ts";
import { runCreation, type StepReport } from "./workspace-creation.ts";
import { ownCount } from "./worktree-folders.ts";

interface CreationRequest {
  operationId: string;
  name: string;
  start: StartChoice;
}
interface Creation {
  projectId: string;
  ownerId: number;
  stop: AbortController;
  saving: boolean;
}
interface WorkspaceOptions {
  home: string;
  store: ProjectStore;
  sessions: WorkspaceSessions;
  inFront: () => boolean;
  overlayOf?: (projectId: string) => Promise<Overlay>;
}
export interface Workspaces {
  handlers: Pick<
    BridgeHandlers,
    | "workspaces.prepare"
    | "workspaces.create"
    | "workspaces.cancel"
    | "workspaces.inspect"
    | "workspaces.archive"
    | "workspaces.copy-branch"
  >;
  stopAll(): Promise<void>;
}

const creationsAtOnce = 4;
const readsAtOnce = 4;
const creationStopMs = 20_000;
const copyGapMs = 1000;
const copyWithinMs = 2000;

const detailLimit = 300;
const canceledSentence = "You stopped making the workspace.";
const busyReading = "Satellite is busy with other workspaces. Try again in a moment.";
const copySentences = {
  gone: "That workspace's folder is gone, so Satellite can't copy its branch name.",
  archiving: "Satellite is archiving that workspace, so its branch name can't be copied.",
  behind: "Satellite copies a branch name only while its window is in front.",
  often: "Satellite copies one branch name at a time. Try again in a moment.",
  late: "Reading the branch took too long, so Satellite copied nothing. Try again.",
  replaced: "You asked for another branch name, so Satellite didn't copy this one.",
};
const notSavable =
  "Satellite can't save its project list right now, so it won't make a workspace. Restart Satellite, then try again.";

function unavailable(name: string): BridgeFailure {
  return new BridgeFailure(
    "refused",
    `${name} isn't available right now, so Satellite can't make a workspace in it.`,
  );
}

async function recordOf(store: ProjectStore, projectId: string, workspaceId: string) {
  const project = await store.project(projectId);
  const record = project.workspaces.find((workspace) => workspace.id === workspaceId);
  if (record === undefined) {
    throw new BridgeFailure("not-found", "That workspace is not in Satellite.");
  }
  return { project, record };
}

function clipped(detail: string | null): string | null {
  if (detail === null || detail.length <= detailLimit) return detail;
  return `${detail.slice(0, detailLimit - 1)}…`;
}

export function workspaceHandlers({
  home,
  store,
  sessions,
  inFront,
  overlayOf = () => Promise.resolve(emptyOverlay),
}: WorkspaceOptions): Workspaces {
  const quitting = new AbortController();
  const availableName = async (project: StoredProject) => {
    const name = projectName(project.path);
    if (!(await store.available(project))) throw unavailable(name);
    return name;
  };
  const running = new Set<Promise<unknown>>();
  const creations = new Map<string, Creation>();
  const inspections = new Map<string, Promise<BridgeResponse<"workspaces.inspect">>>();
  const preparations = new Map<string, Promise<BridgeResponse<"workspaces.prepare">>>();
  const archives = new Set<string>();
  const copies = new Map<string, Promise<BridgeResponse<"workspaces.copy-branch">>>();
  let lastCopy = Number.NEGATIVE_INFINITY;
  let lastWrite = Number.NEGATIVE_INFINITY;
  let writing = false;
  const tooSoon = (now: number, last: number) => writing || now - last < copyGapMs;
  const pagesGone = new WeakMap<BridgeOwner, AbortSignal>();
  const goneSignal = (owner: BridgeOwner) => {
    const known = pagesGone.get(owner);
    if (known !== undefined) return known;
    const gone = new AbortController();
    owner.onGone(() => {
      gone.abort();
    });
    pagesGone.set(owner, gone.signal);
    return gone.signal;
  };
  const readsFull = () =>
    inspections.size + preparations.size + archives.size + copies.size >= readsAtOnce;
  const shared = <T>(pending: Map<string, Promise<T>>, key: string, work: () => Promise<T>) => {
    const running = pending.get(key);
    if (running !== undefined) return running;
    if (readsFull()) return Promise.reject(new BridgeFailure("refused", busyReading));
    const started = work();
    pending.set(key, started);
    const settle = () => {
      pending.delete(key);
    };
    started.then(settle, settle);
    return started;
  };
  const track = <T>(work: Promise<T>, settled: () => void): Promise<T> => {
    running.add(work);
    const settle = () => {
      running.delete(work);
      settled();
    };
    work.then(settle, settle);
    return work;
  };
  const archive = async (projectId: string, workspaceId: string, fingerprint: string) => {
    const { project, record } = await recordOf(store, projectId, workspaceId);
    const result = await archiveWorkspace(home, project, record, fingerprint, sessions);
    try {
      await store.removeWorkspace(project.id, record.id);
    } catch {
      throw new BridgeFailure(
        "failed",
        `Git removed ${record.name}, but Satellite couldn't update its list. The next list drops it.`,
      );
    }
    return result;
  };
  const copyBranch = async (workspace: WorkspaceRef, owner: BridgeOwner) => {
    const started = performance.now();
    if (!inFront()) throw new BridgeFailure("refused", copySentences.behind);
    if (tooSoon(started, lastCopy)) throw new BridgeFailure("limit", copySentences.often);
    lastCopy = started;
    const signal = AbortSignal.any([quitting.signal, goneSignal(owner)]);
    const folder = await sessionFolder(home, store, workspace, copySentences);
    const branch = await branchToCopy(folder, signal);
    const latest = await recordedFolder(store, workspace, copySentences.archiving);
    if (latest.path !== folder) throw new BridgeFailure("not-found", copySentences.gone);
    signal.throwIfAborted();
    const now = performance.now();
    if (lastCopy !== started) throw new BridgeFailure("refused", copySentences.replaced);
    if (now - started > copyWithinMs) throw new BridgeFailure("failed", copySentences.late);
    if (tooSoon(now, lastWrite)) throw new BridgeFailure("limit", copySentences.often);
    if (!inFront()) throw new BridgeFailure("refused", copySentences.behind);
    writing = true;
    try {
      await copyText(branch);
    } catch (error) {
      console.error("A branch name could not be copied", error);
      throw new BridgeFailure("failed", "Satellite couldn't copy the branch name. Try again.");
    } finally {
      writing = false;
      lastWrite = performance.now();
    }
    return {};
  };
  const create = async (
    project: StoredProject,
    projectLabel: string,
    request: CreationRequest,
    owner: BridgeOwner,
    signal: AbortSignal,
    creation: Creation,
  ) => {
    const { operationId, name, start } = request;
    const taken = await nameTaken(home, project.path, name, projectLabel);
    if (taken !== null) throw new BridgeFailure("refused", taken);
    let made: StoredWorkspace | undefined;
    const steps = creationSteps({
      home,
      root: project.path,
      project: projectLabel,
      name,
      start,
      signal,
      overlay: await overlayOf(project.id),
      save: async (workspace) => {
        creation.saving = true;
        await store.addWorkspace(project.id, workspace);
        made = workspace;
      },
    });
    const report = ({ step, state, detail }: StepReport) => {
      owner.emit("workspaces.step", { operationId, step, state, detail: clipped(detail) });
    };
    const result = await runCreation(steps, report);
    if (!result.ok) {
      const refused =
        result.step === "start" ||
        (result.step === "branch" && result.sentence.endsWith(" Pick another name."));
      throw new BridgeFailure(
        refused ? "refused" : "failed",
        failureSentence(result, name, projectLabel),
      );
    }
    if (made === undefined) throw new Error("a finished creation saved no workspace");
    return {
      workspace: {
        key: made.id,
        name: made.name,
        branch: made.branch,
        ahead: null,
        behind: null,
        changed: null,
        outside: false,
        inside: null,
      },
    };
  };
  return {
    async stopAll() {
      quitting.abort();
      await answerWithin(Promise.allSettled([...running]), creationStopMs);
    },
    handlers: {
      "workspaces.prepare": ({ projectId }) =>
        shared(preparations, projectId, async () => {
          const project = await store.project(projectId);
          await availableName(project);
          return prepareWorkspace(project.path, home);
        }),
      "workspaces.create": async ({ operationId, projectId, name, start }, owner) => {
        const projectLabel = await availableName(await store.project(projectId));
        const project = await store.project(projectId);
        if (store.removing.has(projectId)) {
          throw new BridgeFailure("refused", `Satellite is removing ${projectLabel}.`);
        }
        if (store.creating.has(projectId)) {
          throw new BridgeFailure(
            "refused",
            `Satellite is already making a workspace in ${projectLabel}.`,
          );
        }
        if (store.creating.size >= creationsAtOnce) {
          throw new BridgeFailure(
            "refused",
            "Satellite is making four workspaces already. Try again when one is done.",
          );
        }
        if (ownCount(home, project.workspaces) >= workspaceLimit) {
          throw new BridgeFailure("limit", workspaceLimitSentence(projectLabel));
        }
        if (creations.has(operationId)) {
          throw new BridgeFailure("refused", "That creation is already running.");
        }
        store.creating.add(projectId);
        const stop = new AbortController();
        const creation = { projectId, ownerId: owner.id, stop, saving: false };
        creations.set(operationId, creation);
        const signal = AbortSignal.any([quitting.signal, stop.signal]);
        const work = store.writable().then((writable) => {
          if (!writable) throw new BridgeFailure("failed", notSavable);
          return create(
            project,
            projectLabel,
            { operationId, name, start },
            owner,
            signal,
            creation,
          );
        });
        return track(work, () => {
          store.creating.delete(projectId);
          creations.delete(operationId);
        });
      },
      "workspaces.cancel": async ({ operationId, projectId }, owner) => {
        await store.project(projectId);
        const creation = creations.get(operationId);
        if (creation?.projectId !== projectId || creation.ownerId !== owner.id || creation.saving) {
          return { canceled: false };
        }
        creation.stop.abort(canceledSentence);
        return { canceled: true };
      },
      "workspaces.inspect": ({ projectId, workspaceId }) =>
        shared(inspections, `${projectId}/${workspaceId}`, () =>
          recordOf(store, projectId, workspaceId).then(({ project, record }) =>
            inspectWorkspace(home, project, record, sessions.countInside(record.path)),
          ),
        ),
      "workspaces.archive": ({ projectId, workspaceId, fingerprint }) => {
        if (quitting.signal.aborted) {
          return Promise.reject(new BridgeFailure("failed", "Satellite is quitting."));
        }
        if (store.busy.has(workspaceId)) {
          return Promise.reject(
            new BridgeFailure("refused", "Satellite is already archiving that workspace."),
          );
        }
        if (readsFull()) return Promise.reject(new BridgeFailure("refused", busyReading));
        store.busy.add(workspaceId);
        archives.add(workspaceId);
        return track(archive(projectId, workspaceId, fingerprint), () => {
          store.busy.delete(workspaceId);
          archives.delete(workspaceId);
        });
      },
      "workspaces.copy-branch": ({ workspace }, owner) =>
        shared(copies, `${String(owner.id)}/${workspace.projectId}/${workspace.workspace}`, () =>
          copyBranch(workspace, owner),
        ),
    },
  };
}
