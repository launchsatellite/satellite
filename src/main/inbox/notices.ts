import type { AgentId, WorkspaceRef } from "../../shared/bridge-contract.ts";
import type { BridgeOwner } from "../bridge/registry.ts";
import { noticeText, type NoticeSubject, type NoticeText } from "./notice-text.ts";

export interface Needing {
  workspace: WorkspaceRef;
  owner: BridgeOwner;
  reason: AgentId | "custom" | "pull-request";
}
export interface ShownNotice {
  close(): void;
}
export interface NoticesOptions {
  inFront: () => boolean;
  subject: (ref: WorkspaceRef) => Promise<NoticeSubject | undefined>;
  show: (text: NoticeText, onClick: () => void) => ShownNotice | undefined;
  setBadge: (count: number) => void;
  open: (target: Needing) => void;
}
export interface Notices {
  update(needing: readonly Needing[]): void;
  setEnabled(on: boolean): void;
  stop(): void;
  seen(): void;
}
interface Due extends Needing {
  besidePullRequest: boolean;
}
interface Named {
  entry: Needing;
  subject: NoticeSubject;
}

export const noticeGapMs = 5000;

function placeKey({ projectId, workspace }: WorkspaceRef): string {
  return `${projectId}/${workspace}`;
}

export function createNotices({ inFront, subject, show, setBadge, open }: NoticesOptions): Notices {
  let enabled = true;
  let stopped = false;
  let needing = new Map<string, Needing>();
  const pending = new Map<string, Due>();
  const retry = new Map<string, Due>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let shownAt: number | undefined;
  let shown:
    { notice: ShownNotice; keys: string[]; told: Set<string>; forSession: boolean } | undefined;
  let failureLogged = false;
  let runs = 0;
  const quiet = () => stopped || !enabled || inFront();
  const clearTimer = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const forgetWaiting = () => {
    pending.clear();
    retry.clear();
    clearTimer();
  };
  const closeShown = () => {
    shown?.notice.close();
    shown = undefined;
  };
  const failed = (error: unknown) => {
    if (failureLogged) return;
    failureLogged = true;
    console.error("Satellite could not show a notification", error);
  };
  const present = async (entries: readonly Due[]): Promise<boolean> => {
    runs += 1;
    const run = runs;
    const subjects = await Promise.allSettled(entries.map(({ workspace }) => subject(workspace)));
    if (quiet()) return false;
    const named = entries.flatMap((entry, index): Named[] => {
      const key = placeKey(entry.workspace);
      const found = subjects[index];
      const current = needing.get(key);
      if (current === undefined || found === undefined) return [];
      if (entry.besidePullRequest && current.reason === "pull-request") return [];
      if (found.status === "rejected" || run !== runs) {
        if (found.status === "rejected") failed(found.reason);
        retry.set(key, entry);
        return [];
      }
      return found.value === undefined ? [] : [{ entry: current, subject: found.value }];
    });
    const [first, ...rest] = named;
    const target = named.at(-1);
    if (first === undefined || target === undefined) return false;
    const single = rest.length === 0 && needing.size === 1;
    const keys = single ? [placeKey(first.entry.workspace)] : [...needing.keys()];
    closeShown();
    const words = noticeText(
      [first.subject, ...rest.map(({ subject }) => subject)],
      needing.size,
      first.entry.reason,
    );
    const notice = show(words, () => {
      const alone = single ? needing.get(keys[0] ?? "") : undefined;
      open(alone ?? [...needing.values()].at(-1) ?? target.entry);
    });
    if (notice !== undefined) {
      shown = {
        notice,
        keys,
        told: new Set(keys),
        forSession: single && first.entry.reason !== "pull-request",
      };
    }
    return true;
  };
  const flush = () => {
    clearTimer();
    const entries = [...pending.values()].filter(
      ({ workspace }) => shown?.told.has(placeKey(workspace)) !== true,
    );
    pending.clear();
    if (entries.length === 0 || quiet()) return;
    const before = shownAt;
    const stamp = Date.now();
    shownAt = stamp;
    present(entries)
      .then((showed) => {
        if (!showed && shownAt === stamp) shownAt = before;
      })
      .catch(failed);
  };
  const schedule = () => {
    if (pending.size === 0 || timer !== undefined) return;
    const wait = shownAt === undefined ? 0 : shownAt + noticeGapMs - Date.now();
    if (wait <= 0) flush();
    else timer = setTimeout(flush, wait);
  };
  return {
    update(list) {
      const listed = new Map<string, Needing>();
      for (const entry of list) {
        const key = placeKey(entry.workspace);
        if (!listed.has(key)) listed.set(key, entry);
      }
      const started = [...listed].filter(([key, entry]) => {
        const before = needing.get(key);
        return (
          before === undefined ||
          (before.reason === "pull-request" && entry.reason !== "pull-request")
        );
      });
      const next = new Map<string, Needing>();
      for (const key of needing.keys()) {
        const entry = listed.get(key);
        if (entry !== undefined) next.set(key, entry);
      }
      for (const [key, entry] of started) {
        next.delete(key);
        next.set(key, entry);
      }
      if (next.size !== needing.size) setBadge(next.size);
      const announce = !quiet();
      for (const [key, entry] of started) {
        shown?.told.delete(key);
        if (announce && !pending.has(key)) {
          pending.set(key, { ...entry, besidePullRequest: needing.has(key) });
        }
      }
      for (const [key, entry] of retry) {
        if (announce && next.has(key) && shown?.told.has(key) !== true) {
          pending.set(key, entry);
        }
      }
      retry.clear();
      for (const key of pending.keys()) {
        if (!next.has(key)) pending.delete(key);
      }
      needing = next;
      if (shown !== undefined) {
        const { keys, forSession } = shown;
        const waits = list.some(
          (entry) =>
            keys.includes(placeKey(entry.workspace)) &&
            (!forSession || entry.reason !== "pull-request"),
        );
        if (!waits) closeShown();
      }
      schedule();
    },
    setEnabled(on) {
      enabled = on;
      if (on) return;
      forgetWaiting();
      closeShown();
    },
    stop() {
      stopped = true;
      forgetWaiting();
    },
    seen: forgetWaiting,
  };
}
