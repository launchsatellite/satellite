import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ProcessRow, WorkspaceRef } from "../../shared/bridge-contract.ts";
import { invoke } from "../bridge/bridge-client.ts";
import { createSchedule, type Pace } from "../ui/refresh-schedule.ts";
import type { Notify } from "../ui/toast.tsx";
import { heldAgain } from "./process-words.ts";

export interface Processes {
  rowsOf: (ref: WorkspaceRef) => readonly ProcessRow[];
  moreOf: (ref: WorkspaceRef) => number;
  stopping: ReadonlySet<string>;
  readProblem: string | null;
  stopProblemOf: (ref: WorkspaceRef) => string | null;
  refresh: () => void;
  stop: (row: ProcessRow) => void;
}
interface ProcessesInput {
  copy: string | null;
  live: string;
  finished: string;
  notify: Notify;
}
type ProcessesMore = readonly { workspace: WorkspaceRef; count: number }[];
interface StopProblem {
  workspace: WorkspaceRef;
  text: string;
}
interface Shown {
  rows: readonly ProcessRow[];
  more: ProcessesMore;
  key: string;
}

const pace: Pace = { firstMs: 10_000, maxMs: 30_000, factor: 4 };
const keptProblems = 20;
const noProblems: ReadonlyMap<string, StopProblem> = new Map();
const nothing: Shown = { rows: [], more: [], key: "" };

export function stopKey(row: ProcessRow): string {
  return `${String(row.pid)}/${String(row.started)}`;
}

function isVisible(): boolean {
  return document.visibilityState === "visible";
}

function without(
  problems: ReadonlyMap<string, StopProblem>,
  key: string,
): ReadonlyMap<string, StopProblem> {
  return problems.has(key) ? new Map([...problems].filter(([known]) => known !== key)) : problems;
}

function shownKey(rows: readonly ProcessRow[], more: ProcessesMore): string {
  return JSON.stringify([rows, more]);
}

export function useProcesses({ copy, live, finished, notify }: ProcessesInput): Processes {
  const [shown, setShown] = useState<Shown>(nothing);
  const [stopping, setStopping] = useState<ReadonlySet<string>>(new Set());
  const [ended, setEnded] = useState<ReadonlySet<string>>(new Set());
  const [problems, setProblems] = useState(noProblems);
  const [readProblem, setReadProblem] = useState<string | null>(null);
  const refreshNow = useRef<() => void>(() => undefined);
  const endedAt = useRef(new Map<string, number>());
  const previous = useRef({ live, finished });
  const visit = useRef({ copy });
  useEffect(() => {
    visit.current = { copy };
  }, [copy]);
  const running = live !== "";
  const [readFor, setReadFor] = useState(copy);
  if (readFor !== copy) {
    setReadFor(copy);
    setShown(nothing);
    setStopping(new Set());
    setEnded(new Set());
    setProblems(noProblems);
  }

  if (!running && shown !== nothing) setShown(nothing);
  if (!running && ended.size > 0) setEnded(new Set());
  if (!running && problems.size > 0) setProblems(noProblems);
  if (!running && readProblem !== null) setReadProblem(null);

  useEffect(() => {
    if (!running) {
      refreshNow.current = () => undefined;
      return;
    }
    let stopped = false;
    const schedule = createSchedule(
      {
        visible: isVisible,
        now: () => performance.now(),
        after: (ms, run) => {
          const timer = setTimeout(run, ms);
          return () => {
            clearTimeout(timer);
          };
        },
        read: async () => {
          const askedAt = Date.now();
          const result = await (copy === null
            ? invoke("processes.list", {})
            : invoke("cloud.processes", { copy }));
          if (!result.ok) {
            if (!stopped) setReadProblem(result.error.message);
            return { files: false, key: "" };
          }
          const { rows, more } = result.value;
          const at = copy === null ? result.value.at : askedAt;
          if (!stopped) {
            setReadProblem(null);
            const listed = new Set(rows.map(stopKey));
            setProblems((current) => {
              const still = [...current].filter(([key]) => listed.has(key));
              return still.length === current.size ? current : new Map(still);
            });
            setEnded((current) => {
              const back = heldAgain(current, endedAt.current, listed, at);
              return back.length === 0
                ? current
                : new Set([...current].filter((key) => !back.includes(key)));
            });
            const key = shownKey(rows, more);
            setShown((current) => (current.key === key ? current : { rows, more, key }));
          }
          return {
            files: true,
            key: JSON.stringify(rows.map(({ pid, started, ports }) => [pid, started, ports])),
          };
        },
      },
      pace,
    );
    const onVisibility = () => {
      if (isVisible()) schedule.refresh();
      else schedule.hide();
    };
    refreshNow.current = schedule.refresh;
    document.addEventListener("visibilitychange", onVisibility);
    schedule.start();
    return () => {
      stopped = true;
      refreshNow.current = () => undefined;
      document.removeEventListener("visibilitychange", onVisibility);
      schedule.stop();
    };
  }, [running, copy]);

  useEffect(() => {
    const before = previous.current;
    previous.current = { live, finished };
    if (before.live === "" || live === "") return;
    if (before.live !== live || before.finished !== finished) refreshNow.current();
  }, [live, finished]);

  const liveIds = useMemo(() => new Set(live.split(" ").filter((id) => id !== "")), [live]);
  const rowsOf = useCallback(
    (ref: WorkspaceRef) =>
      shown.rows.filter(
        (row) =>
          row.workspace.projectId === ref.projectId &&
          row.workspace.workspace === ref.workspace &&
          liveIds.has(row.session) &&
          !ended.has(stopKey(row)),
      ),
    [shown.rows, liveIds, ended],
  );

  const stop = useCallback(
    (row: ProcessRow) => {
      const key = stopKey(row);
      setProblems((current) => without(current, key));
      setStopping((current) => new Set(current).add(key));
      const stoppedIn = visit.current;
      const target = { pid: row.pid, started: row.started };
      void (
        copy === null
          ? invoke("processes.stop", target)
          : invoke("cloud.stop-process", { copy, ...target })
      ).then((result) => {
        if (visit.current !== stoppedIn) {
          if (!result.ok && result.error.code !== "not-found") {
            notify(result.error.message, "error");
          }
          return;
        }
        if (result.ok || result.error.code === "not-found") {
          endedAt.current.set(key, Date.now());
          setEnded((current) => new Set(current).add(key));
        } else {
          const failed = { workspace: row.workspace, text: result.error.message };
          setProblems(
            (current) =>
              new Map([...without(current, key), [key, failed] as const].slice(-keptProblems)),
          );
          notify(result.error.message, "error");
        }
        setStopping((current) => {
          const next = new Set(current);
          next.delete(key);
          return next;
        });
        refreshNow.current();
      });
    },
    [copy, notify],
  );

  const refresh = useCallback(() => {
    refreshNow.current();
  }, []);

  const moreOf = useCallback(
    (ref: WorkspaceRef) =>
      shown.more
        .filter(
          ({ workspace }) =>
            workspace.projectId === ref.projectId && workspace.workspace === ref.workspace,
        )
        .reduce((total, { count }) => total + count, 0),
    [shown.more],
  );

  const stopProblemOf = useCallback(
    (ref: WorkspaceRef) =>
      [...problems.values()].findLast(
        ({ workspace }) =>
          workspace.projectId === ref.projectId && workspace.workspace === ref.workspace,
      )?.text ?? null,
    [problems],
  );

  return {
    rowsOf,
    moreOf,
    stopping,
    readProblem,
    stopProblemOf,
    refresh,
    stop,
  };
}
