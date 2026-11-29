import { useCallback, useEffect, useRef, useState } from "react";
import { isWatched, onWatchedChange } from "../bridge/watch-news.ts";
import {
  bridgeLimits,
  type BridgeResult,
  type ChangedFile,
  type ChangesList,
  type ChangesView,
  type WorkspaceRef,
} from "../../shared/bridge-contract.ts";
import { invoke } from "../bridge/bridge-client.ts";
import { createSchedule } from "../ui/refresh-schedule.ts";
import { unavailableSentence } from "./change-words.ts";
import { commitsAfter, type KeptCommits } from "./kept-commits.ts";

interface Header {
  workspace: string;
  base: string | null;
  ahead: number | null;
  behind: number | null;
}

interface ListedPlace {
  list: ChangesList | undefined;
  error: string | null;
  commits: KeptCommits | undefined;
}

const keptLists = bridgeLimits.workspacesPerProject + bridgeLimits.outsideWorktreesPerProject + 1;
const noFiles: readonly ChangedFile[] = [];
const transientReasons = new Set(["hung", "failed"]);

export function isVisible(): boolean {
  return document.visibilityState === "visible";
}

export function sinceFirstRead(shown: ChangesList | undefined, next: ChangesList): ChangesList {
  if (shown?.head !== next.head) return next;
  const same = JSON.stringify(shown.changes) === JSON.stringify(next.changes);
  return same ? { ...next, readAt: shown.readAt } : next;
}

function answered(
  current: ListedPlace | undefined,
  result: BridgeResult<ChangesList>,
): Omit<ListedPlace, "commits"> {
  const shown = current?.list;
  if (!result.ok) return { list: shown, error: result.error.message };
  const { changes } = result.value;
  if (
    changes.kind === "unavailable" &&
    transientReasons.has(changes.reason) &&
    shown?.changes.kind === "files"
  ) {
    return { list: shown, error: unavailableSentence(changes.reason, shown.base) };
  }
  return { list: sinceFirstRead(shown, result.value), error: null };
}

function withAnswer(
  lists: ReadonlyMap<string, ListedPlace>,
  place: string,
  result: BridgeResult<ChangesList>,
): ReadonlyMap<string, ListedPlace> {
  const current = lists.get(place);
  const next = { ...answered(current, result), commits: commitsAfter(current?.commits, result) };
  if (
    current?.error === next.error &&
    JSON.stringify([current.list, current.commits]) === JSON.stringify([next.list, next.commits])
  ) {
    return lists;
  }
  const kept = new Map(lists);
  kept.delete(place);
  kept.set(place, next);
  const oldest = kept.keys().next().value;
  if (kept.size > keptLists && oldest !== undefined) kept.delete(oldest);
  return kept;
}

function sameHeader(current: Header | null, next: Header): boolean {
  return (
    current?.workspace === next.workspace &&
    current.base === next.base &&
    current.ahead === next.ahead &&
    current.behind === next.behind
  );
}

export interface ListedChanges {
  list: ChangesList | undefined;
  error: string | null;
  commits: KeptCommits | undefined;
  fresh: boolean;
  answeredVisit: number | null;
  onAnswer: (listen: () => void) => () => void;
}

export function fileVersion(file: ChangedFile): string {
  const { stamp, tracked, kind, from, added, removed } = file;
  return [stamp, tracked, kind, from, added, removed].join("\u0000");
}

function sameCount(a: number | null, b: number | null): boolean {
  return a === b || a === null || b === null;
}

export function sameDiff(a: ChangedFile, b: ChangedFile): boolean {
  return (
    a.stamped &&
    b.stamped &&
    a.path === b.path &&
    a.stamp === b.stamp &&
    a.kind === b.kind &&
    a.from === b.from &&
    sameCount(a.added, b.added) &&
    sameCount(a.removed, b.removed)
  );
}

export function workspacePlace({ projectId, workspace }: WorkspaceRef): string {
  return `${projectId}/${workspace}`;
}

export function changesPlace(workspace: WorkspaceRef, view: ChangesView): string {
  return `${workspacePlace(workspace)}/${view}`;
}

export function filesOf(list: ChangesList | undefined): readonly ChangedFile[] {
  return list?.changes.kind === "files" ? list.changes.files : noFiles;
}

export function useChanges(
  workspace: WorkspaceRef | null,
  view: ChangesView,
  reading: boolean,
  finished: string,
  visit: number | null,
): ListedChanges & { header: Header | undefined } {
  const [kept, setKept] = useState<ReadonlyMap<string, ListedPlace>>(new Map());
  const [freshPlace, setFreshPlace] = useState<string | null>(null);
  const [answeredVisit, setAnsweredVisit] = useState<number | null>(null);
  const visitNow = useRef(visit);
  const listeners = useRef(new Set<() => void>());
  const [header, setHeader] = useState<Header | null>(null);
  const refresh = useRef<() => void>(() => undefined);
  const calm = useRef<() => void>(() => undefined);
  const seen = useRef<{ place: string | null; finished: string }>({ place: null, finished });
  const projectId = workspace?.projectId;
  const key = workspace?.workspace;
  const place = workspace === null ? null : changesPlace(workspace, view);
  const here = workspace === null ? null : workspacePlace(workspace);
  const readPlace = reading ? place : null;
  const [askedPlace, setAskedPlace] = useState(readPlace);
  if (askedPlace !== readPlace) {
    setAskedPlace(readPlace);
    setFreshPlace(null);
  }

  useEffect(() => {
    visitNow.current = visit;
  }, [visit]);

  useEffect(() => {
    if (projectId === undefined || key === undefined || readPlace === null) return;
    let stopped = false;
    const schedule = createSchedule({
      visible: isVisible,
      focused: () => document.hasFocus(),
      watched: () => isWatched([projectId]),
      now: () => performance.now(),
      after: (ms, run) => {
        const timer = setTimeout(run, ms);
        return () => {
          clearTimeout(timer);
        };
      },
      read: async () => {
        const visitAtStart = visitNow.current;
        const result = await invoke("changes.list", {
          workspace: { projectId, workspace: key },
          view,
        });
        if (!stopped) {
          setKept((current) => withAnswer(current, readPlace, result));
          setFreshPlace(result.ok && result.value.changes.kind === "files" ? readPlace : null);
          if (result.ok) {
            const files = result.value.changes.kind === "files";
            if (files) {
              setAnsweredVisit(visitAtStart);
              for (const listen of listeners.current) listen();
            }
            const { base, ahead, behind } = result.value;
            const next = { workspace: `${projectId}/${key}`, base, ahead, behind };
            setHeader((current) => (sameHeader(current, next) ? current : next));
          }
        }
        return {
          files: result.ok && result.value.changes.kind === "files",
          key: JSON.stringify(result.ok ? { ...result.value, readAt: 0 } : result),
        };
      },
    });
    const onVisibility = () => {
      if (isVisible()) schedule.refresh();
      else schedule.hide();
    };
    refresh.current = schedule.refresh;
    calm.current = schedule.calm;
    window.addEventListener("focus", schedule.refresh);
    document.addEventListener("visibilitychange", onVisibility);
    schedule.start();
    const unwatch = onWatchedChange((changed) => {
      if (changed.has(projectId)) schedule.nudge();
    });
    return () => {
      stopped = true;
      unwatch();
      schedule.stop();
      refresh.current = () => undefined;
      calm.current = () => undefined;
      window.removeEventListener("focus", schedule.refresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [projectId, key, view, readPlace]);

  useEffect(() => {
    const before = seen.current;
    seen.current = { place, finished };
    if (before.place === place && before.finished !== finished && finished !== "") {
      refresh.current();
    }
  }, [place, finished]);

  useEffect(() => {
    if (visit !== null) calm.current();
  }, [visit]);

  const onAnswer = useCallback((listen: () => void) => {
    const listening = listeners.current;
    listening.add(listen);
    return () => {
      listening.delete(listen);
    };
  }, []);

  const shownHeader = header?.workspace === here ? header : undefined;
  const listed = place === null ? undefined : kept.get(place);
  return {
    list: listed?.list,
    error: listed?.error ?? null,
    commits: listed?.commits,
    fresh: readPlace !== null && freshPlace === readPlace,
    answeredVisit,
    onAnswer,
    header: shownHeader,
  };
}
