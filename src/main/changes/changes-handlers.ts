import type {
  ChangedFile,
  ChangesList,
  ChangesView,
  FileSides,
  WorkspaceRef,
} from "../../shared/bridge-contract.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import type { BridgeHandlers, BridgeOwner } from "../bridge/registry.ts";
import type { ToolRun } from "../platform/tools.ts";
import { gitReadMs, storedObjects, runGit } from "../workspaces/git-command.ts";
import { samePath } from "../platform/paths.ts";
import type { ProjectStore } from "../projects/project-list.ts";
import { sessionFolder } from "../sessions/session-folder.ts";
import { countUnpushed, hasRemote, readTracking } from "../workspaces/branch-tracking.ts";
import { currentBranch, headOid, mergeBase, resolveBase } from "./change-base.ts";
import {
  isClean,
  readChangeList,
  settledHead,
  settleSignal,
  type ChangeRecord,
} from "./change-list.ts";
import { readCommits } from "./commit-list.ts";
import { conflictCheck, knownConflict, type ConflictCheck } from "./conflict-check.ts";
import { asGitStores, readBlobSide, readWorktreeSide, type SideRead } from "./file-sides.ts";
import { createReadQueue } from "../../shared/read-queue.ts";

export interface Changes {
  handlers: Pick<BridgeHandlers, "changes.list" | "changes.file">;
  stopReads(covers: (folder: string) => boolean): Promise<void>;
  stopAll(): Promise<void>;
}
export interface ActiveRead {
  controller: AbortController;
  folder: string | undefined;
  done: Promise<unknown>;
}
export type PullRequestBase = (
  workspace: WorkspaceRef,
  branch: string,
) => string | null | Promise<string | null>;
interface ListRead {
  view: ChangesView;
  controller: AbortController;
  answer: Promise<ChangesList>;
}
interface CachedList {
  folder: string;
  records: Map<string, ChangeRecord>;
  chars: number;
}
interface Trial {
  folder: string;
  head: string;
  base: string;
}
interface PageReads {
  lists: Map<string, ListRead>;
  file: AbortController | undefined;
  cache: Map<string, CachedList>;
}
type Unavailable = Extract<ChangesList["changes"], { kind: "unavailable" }>["reason"];
type Header = Omit<ChangesList, "changes">;

function conflictOf(found: ConflictCheck | null): ChangesList["conflict"] {
  if (found === null || found.kind === "none") return null;
  return found;
}

const changesReadSlots = 4;
export const changesStopWaitMs = 5000;

const changesQueued = 16;
const cachedLists = 8;
const cachedChars = 8_388_608;
const recordChars = 200;
const nameLimit = 255;
const shortOidLength = 7;
const changesSentences = {
  gone: "That workspace's folder is gone, so Satellite can't show its changes.",
  archiving: "Satellite is archiving that workspace, so its changes can't be read.",
};
const notListedSentence =
  "That file is no longer in the list of changes. The list refreshes in a moment.";
const movedOnSentence = "Satellite moved on to a newer read.";
const emptyText: SideRead = { kind: "text", text: "" };

function notListed(): BridgeFailure {
  return new BridgeFailure("not-found", notListedSentence);
}

export function movedOn(): BridgeFailure {
  return new BridgeFailure("refused", movedOnSentence);
}

export async function waitForReads(stopping: readonly ActiveRead[]): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const bound = new Promise<void>((settle) => {
    timer = setTimeout(settle, changesStopWaitMs);
  });
  try {
    await Promise.race([Promise.all(stopping.map((read) => read.done)), bound]);
  } finally {
    clearTimeout(timer);
  }
}

function keyOf(ref: WorkspaceRef, view: ChangesView): string {
  return `${ref.projectId}/${ref.workspace}/${view}`;
}

function shortName(name: string | null | undefined): string | null {
  return name === null || name === undefined || name === "" ? null : name.slice(0, nameLimit);
}

function shortOid(oid: string | null): string | null {
  return oid === null ? null : oid.slice(0, shortOidLength);
}

function listedFile(record: ChangeRecord): ChangedFile {
  const { path, from, letter, tracked, kind, added, removed, stamp, stamped } = record;
  return { path, from, letter, tracked, kind, added, removed, stamp, stamped };
}

function cachedList(folder: string, records: readonly ChangeRecord[]): CachedList {
  const chars = records.reduce(
    (total, record) => total + record.path.length + (record.from?.length ?? 0) + recordChars,
    0,
  );
  return { folder, records: new Map(records.map((record) => [record.path, record])), chars };
}

function remember(page: PageReads, key: string, list: CachedList): void {
  page.cache.delete(key);
  page.cache.set(key, list);
  let chars = [...page.cache.values()].reduce((total, cached) => total + cached.chars, 0);
  for (const [oldest, cached] of page.cache) {
    if (page.cache.size <= 1 || (page.cache.size <= cachedLists && chars <= cachedChars)) break;
    page.cache.delete(oldest);
    chars -= cached.chars;
  }
}

async function tracking(
  root: string,
  branch: string | null,
  remotes: Promise<ToolRun | undefined>,
  signal: AbortSignal,
) {
  const none = { ahead: null, behind: null };
  if (branch === null) return none;
  signal.throwIfAborted();
  const track = (await readTracking(root, [branch])).get(branch);
  if (track !== null) return { ahead: track?.ahead ?? null, behind: track?.behind ?? null };
  signal.throwIfAborted();
  if ((await hasRemote(root, remotes)) !== true) return none;
  signal.throwIfAborted();
  return { ahead: await countUnpushed(root, branch), behind: null };
}

function sidesOf(original: SideRead, modified: SideRead): FileSides {
  if (original.kind === "refused" || modified.kind === "refused") throw notListed();
  if (original.kind === "text" && modified.kind === "text") {
    return { kind: "text", original: original.text, modified: modified.text };
  }
  const shown = original.kind === "text" ? modified : original;
  if (shown.kind === "text" || shown.kind === "gone") return { kind: "changing" };
  return { kind: shown.kind };
}

async function fileSides(
  folder: string,
  record: ChangeRecord,
  signal: AbortSignal,
): Promise<FileSides> {
  if (record.path.includes("�")) return { kind: "unreadable" };
  if (record.kind === "repository") return { kind: "repository" };
  if (record.kind === "binary") return { kind: "binary" };
  if (record.shape === "link") return { kind: "link" };
  if (record.shape === "mode") return { kind: "mode" };
  if (record.kind === "submodule") {
    const movedInWorktree = record.targetOid === null && record.letter !== "D";
    if (movedInWorktree) return { kind: "submodule", from: null, to: null };
    return { kind: "submodule", from: shortOid(record.sourceOid), to: shortOid(record.targetOid) };
  }
  if (record.letter === "U") return { kind: "unmerged" };
  const { sourceOid } = record;
  const [original, modified] = await Promise.all([
    record.letter === "A" || sourceOid === null
      ? emptyText
      : readBlobSide(folder, sourceOid, signal),
    record.letter === "D"
      ? emptyText
      : readWorktreeSide(folder, record.path).then((side) =>
          asGitStores(folder, record.path, side, signal),
        ),
  ]);
  return sidesOf(original, modified);
}

export function createChanges({
  home,
  store,
  scratch = home,
  waitsForTrial = false,
  pullRequestBase = () => null,
}: {
  home: string;
  store: ProjectStore;
  scratch?: string;
  waitsForTrial?: boolean;
  pullRequestBase?: PullRequestBase;
}): Changes {
  const inSlot = createReadQueue(changesReadSlots, changesQueued);
  const pages = new WeakMap<BridgeOwner, PageReads>();
  const active = new Set<ActiveRead>();

  const pageOf = (owner: BridgeOwner): PageReads => {
    const known = pages.get(owner);
    if (known !== undefined) return known;
    const page: PageReads = { lists: new Map(), file: undefined, cache: new Map() };
    pages.set(owner, page);
    owner.onGone(() => {
      for (const read of page.lists.values()) read.controller.abort(movedOn());
      page.file?.abort(movedOn());
      page.lists.clear();
      page.cache.clear();
      pages.delete(owner);
    });
    return page;
  };

  const owned = <T>(
    controller: AbortController,
    folder: string | undefined,
    work: (read: ActiveRead) => Promise<T>,
  ): Promise<T> => {
    const read: ActiveRead = { controller, folder, done: Promise.resolve() };
    active.add(read);
    const answer = inSlot(controller.signal, async () => {
      const value = await work(read);
      controller.signal.throwIfAborted();
      return value;
    }).finally(() => {
      active.delete(read);
    });
    read.done = answer.catch(() => undefined);
    return answer;
  };

  const trials = new Set<string>();

  const tracked = async <T>(
    controller: AbortController,
    folder: string,
    work: () => Promise<T>,
  ): Promise<T> => {
    const read: ActiveRead = { controller, folder, done: Promise.resolve() };
    active.add(read);
    const running = work();
    read.done = running.then(
      () => undefined,
      () => undefined,
    );
    try {
      return await running;
    } finally {
      active.delete(read);
    }
  };

  const startTrial = async (trial: Trial): Promise<void> => {
    const id = `${trial.folder}\0${trial.head}\0${trial.base}`;
    if (trials.has(id)) return;
    trials.add(id);
    const controller = new AbortController();
    await tracked(controller, trial.folder, () =>
      conflictCheck(scratch, trial.folder, trial.head, trial.base, controller.signal),
    )
      .catch(() => undefined)
      .finally(() => {
        trials.delete(id);
      });
  };

  const readList = async (
    ref: WorkspaceRef,
    view: ChangesView,
    signal: AbortSignal,
    read: ActiveRead,
  ): Promise<{ answer: ChangesList; cached?: CachedList; trial?: Trial }> => {
    const folder = await sessionFolder(home, store, ref, changesSentences);
    read.folder = folder;
    signal.throwIfAborted();
    const project = await store.project(ref.projectId);
    signal.throwIfAborted();
    const head = await headOid(folder, signal);
    signal.throwIfAborted();
    const remotes = runGit(project.path, ["remote"], gitReadMs, undefined, {
      gitVariables: storedObjects,
    });
    const branch = await currentBranch(folder, signal);
    signal.throwIfAborted();
    const compared = {
      head: head ?? null,
      branch: branch ?? null,
      into: typeof branch === "string" ? await pullRequestBase(ref, branch) : null,
    };
    const lookup = await resolveBase(project.path, folder, compared, signal, remotes);
    signal.throwIfAborted();
    const base = lookup.kind === "base" ? lookup.base : null;
    const header: Header = {
      branch: shortName(branch),
      settledHead: null,
      base: shortName(base?.name),
      ...(await tracking(project.path, branch ?? null, remotes, signal)),
      conflict: null,
      commits: null,
    };
    const unavailable = (reason: Unavailable): { answer: ChangesList } => ({
      answer: { ...header, changes: { kind: "unavailable", reason } },
    });
    if (head === undefined) return unavailable("failed");
    if (head === null) return unavailable("no-commits");
    if (view === "branch" && lookup.kind === "failed") return unavailable("failed");
    signal.throwIfAborted();
    const fork = base === null ? null : await mergeBase(folder, head, base.oid, signal);
    signal.throwIfAborted();
    if (view === "branch" && branch !== undefined && fork !== undefined) {
      const start = branch === base?.branch ? null : fork;
      header.commits = await readCommits(folder, head, start, signal);
      signal.throwIfAborted();
    }
    if (view === "branch" && base === null) {
      const own = lookup.kind === "none" && lookup.why === "main-workspace";
      return unavailable(own ? "main-workspace" : "no-base");
    }
    if (view === "branch" && fork === null) return unavailable("unrelated");
    if (view === "branch" && fork === undefined) return unavailable("failed");
    const compareWith = view === "branch" && typeof fork === "string" ? fork : head;
    const trial =
      base !== null && typeof fork === "string" && fork !== base.oid
        ? { folder, head, base: base.oid }
        : undefined;
    signal.throwIfAborted();
    const named = view === "branch" && typeof branch === "string";
    const clean = named && (await isClean(folder, settleSignal(signal)));
    signal.throwIfAborted();
    const list = await readChangeList(folder, compareWith, signal);
    if (list.kind === "unavailable") return unavailable(list.reason);
    if (named && clean) {
      header.settledHead = await settledHead(folder, head, branch, signal);
    }
    return {
      trial,
      answer: {
        ...header,
        changes: {
          kind: "files",
          files: list.records.map(listedFile),
          more: list.more,
          longPaths: list.longPaths,
          untrackedLeftOut: list.untrackedLeftOut,
        },
      },
      cached: cachedList(folder, list.records),
    };
  };

  return {
    handlers: {
      "changes.list": ({ workspace, view }, owner) => {
        const page = pageOf(owner);
        const key = keyOf(workspace, view);
        const running = page.lists.get(key);
        if (running !== undefined) return running.answer;
        for (const [other, read] of page.lists) {
          if (read.view !== view) continue;
          read.controller.abort(movedOn());
          page.lists.delete(other);
        }
        const controller = new AbortController();
        const answer = owned(controller, undefined, async (read) => {
          const {
            answer: listed,
            cached,
            trial,
          } = await readList(workspace, view, controller.signal, read);
          controller.signal.throwIfAborted();
          if (cached === undefined) page.cache.delete(key);
          else remember(page, key, cached);
          return { listed, trial };
        })
          .then(async ({ listed, trial }) => {
            if (trial === undefined) return listed;
            const find = () => knownConflict(trial.folder, trial.head, trial.base);
            const known = find();
            if (known === undefined) {
              const trying = startTrial(trial);
              if (waitsForTrial) {
                await trying;
                return { ...listed, conflict: conflictOf(find() ?? null) };
              }
            }
            return { ...listed, conflict: conflictOf(known ?? null) };
          })
          .finally(() => {
            if (page.lists.get(key)?.controller === controller) page.lists.delete(key);
          });
        page.lists.set(key, { view, controller, answer });
        return answer;
      },
      "changes.file": async ({ workspace, view, path }, owner) => {
        const page = pageOf(owner);
        page.file?.abort(movedOn());
        const controller = new AbortController();
        page.file = controller;
        try {
          const cached = page.cache.get(keyOf(workspace, view));
          const record = cached?.records.get(path);
          if (cached === undefined || record === undefined) throw notListed();
          return await owned(controller, cached.folder, async () => {
            const folder = await sessionFolder(home, store, workspace, changesSentences);
            if (!samePath(folder, cached.folder)) throw notListed();
            controller.signal.throwIfAborted();
            return fileSides(folder, record, controller.signal);
          });
        } finally {
          if (page.file === controller) page.file = undefined;
        }
      },
    },
    async stopAll() {
      const stopping = [...active];
      for (const read of stopping) read.controller.abort(movedOn());
      await waitForReads(stopping);
    },
    async stopReads(covers) {
      const stopping = [...active].filter(
        (read) => read.folder !== undefined && covers(read.folder),
      );
      for (const read of stopping) {
        read.controller.abort(new BridgeFailure("not-found", changesSentences.gone));
      }
      await waitForReads(stopping);
    },
  };
}
