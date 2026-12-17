import type { PullRequestNeed, SessionStatus, WorkspaceRef } from "../../shared/bridge-contract.ts";
import { needsYou } from "../../shared/needs-you.ts";
import { visibleText } from "../../shared/visible-text.ts";
import type { SessionTab } from "../sessions/use-sessions.ts";

export interface SessionReason {
  kind: "session";
  workspace: WorkspaceRef;
  tab: string;
  terminalId: string;
  session: string;
  agent: string;
  onlySession: boolean;
  since: number;
}
interface PullRequestReason {
  kind: "pull-request";
  workspace: WorkspaceRef;
  needs: readonly PullRequestNeed[];
  since: number;
}
export interface PullRequestNeeding {
  workspace: WorkspaceRef;
  needs: readonly PullRequestNeed[];
  since: number;
  at: number;
}
export type InboxReason = SessionReason | PullRequestReason;
export type InboxTarget =
  | Pick<SessionReason, "kind" | "workspace" | "tab" | "terminalId">
  | Pick<PullRequestReason, "kind" | "workspace">;
export interface InboxRow {
  workspace: WorkspaceRef;
  since: number;
  reasons: InboxReason[];
}

const needSentences: Record<PullRequestNeed, string> = {
  checks: "Checks failed on the pull request.",
  review: "A review asks for changes.",
  conflicts: "The pull request has conflicts.",
};

export function sessionSentence([first, ...rest]: readonly SessionReason[]): string {
  if (rest.length > 0) return `${String(rest.length + 1)} sessions need you.`;
  if (first === undefined) return "A session needs you.";
  if (first.onlySession) return `${first.agent} needs you.`;
  return `${visibleText(first.session)} needs you.`;
}

function pullRequestSentence([first]: readonly PullRequestReason[]): string {
  const [need, ...more] = first?.needs ?? [];
  if (need === undefined) return "";
  return more.length > 0 ? "The pull request needs you." : needSentences[need];
}

function placeOf(ref: WorkspaceRef): string {
  return `${ref.projectId}/${ref.workspace}`;
}

export function needsSince(
  previous: { status: SessionStatus; needsSince: number | null },
  status: SessionStatus,
  next: () => number,
): number | null {
  if (!needsYou(status)) return null;
  if (needsYou(previous.status) && previous.needsSince !== null) return previous.needsSince;
  return next();
}

export function inboxReasons(
  tabs: readonly SessionTab[],
  pullRequests: readonly PullRequestNeeding[],
): InboxReason[] {
  const open = new Map<string, number>();
  for (const tab of tabs) {
    const place = placeOf(tab.workspace);
    open.set(place, (open.get(place) ?? 0) + 1);
  }
  const sessions = tabs.flatMap((tab): InboxReason[] =>
    tab.status === "needs-you" && tab.needsSince !== null
      ? [
          {
            kind: "session",
            workspace: tab.workspace,
            tab: tab.key,
            terminalId: tab.terminalId,
            session: tab.name,
            agent: tab.agentName,
            onlySession: open.get(placeOf(tab.workspace)) === 1,
            since: tab.needsSince,
          },
        ]
      : [],
  );
  const requests = pullRequests.flatMap(({ workspace, needs, since }): InboxReason[] =>
    needs.length > 0 ? [{ kind: "pull-request", workspace, needs, since }] : [],
  );
  return [...sessions, ...requests];
}

export function dismissKey(reason: InboxReason): string {
  if (reason.kind === "session") return `session:${reason.tab}:${String(reason.since)}`;
  return `pull-request:${placeOf(reason.workspace)}:${String(reason.since)}:${reason.needs.join(" ")}`;
}

export function inboxRows(
  reasons: readonly InboxReason[],
  listed: (ref: WorkspaceRef) => boolean,
): InboxRow[] {
  const rows = new Map<string, InboxRow>();
  for (const reason of [...reasons].sort((one, other) => one.since - other.since)) {
    if (!listed(reason.workspace)) continue;
    const place = placeOf(reason.workspace);
    const row = rows.get(place);
    if (row === undefined) {
      rows.set(place, { workspace: reason.workspace, since: reason.since, reasons: [reason] });
    } else {
      row.reasons.push(reason);
    }
  }
  const sessionFirst = (reason: InboxReason) => (reason.kind === "session" ? 0 : 1);
  const asking = (row: InboxRow) =>
    row.reasons.some((reason) => reason.kind === "session") ? 0 : 1;
  for (const row of rows.values()) {
    row.reasons.sort((one, other) => sessionFirst(one) - sessionFirst(other));
  }
  return [...rows.values()].sort(
    (one, other) => asking(one) - asking(other) || other.since - one.since,
  );
}

export function reasonSentence(row: InboxRow): string {
  const [first] = row.reasons;
  if (first === undefined) return "";
  if (first.kind === "pull-request") return pullRequestSentence([first]);
  return sessionSentence(row.reasons.filter((reason) => reason.kind === "session"));
}

export function noticeTarget(
  rows: readonly InboxRow[],
  workspace: WorkspaceRef,
): InboxTarget | undefined {
  return rows.find((row) => placeOf(row.workspace) === placeOf(workspace))?.reasons[0];
}

export function doneTargets(
  tabs: readonly SessionTab[],
  listed: (ref: WorkspaceRef) => boolean,
): InboxTarget[] {
  const targets = new Map<string, InboxTarget>();
  const done = tabs.filter((tab) => tab.status === "done" && listed(tab.workspace));
  for (const tab of done.toSorted((one, other) => one.since - other.since)) {
    const place = placeOf(tab.workspace);
    if (targets.has(place)) continue;
    targets.set(place, {
      kind: "session",
      workspace: tab.workspace,
      tab: tab.key,
      terminalId: tab.terminalId,
    });
  }
  return [...targets.values()];
}

export function nextInboxTarget(
  rows: readonly InboxRow[],
  done: readonly InboxTarget[],
  current: WorkspaceRef | null,
  pastNeeding = false,
): InboxTarget | undefined {
  const needing = rows.flatMap((row) => row.reasons.slice(0, 1));
  const places = new Set(needing.map((target) => placeOf(target.workspace)));
  const targets = [...needing, ...done.filter((target) => !places.has(placeOf(target.workspace)))];
  const at =
    current === null
      ? -1
      : targets.findIndex((target) => placeOf(target.workspace) === placeOf(current));
  const from = at === -1 && pastNeeding ? needing.length - 1 : at;
  return targets[(from + 1) % targets.length];
}

export function placeName(label: string, project: string): string {
  return project === "" ? visibleText(label) : `${visibleText(label)}, ${project}`;
}

export function rowName(label: string, project: string, sentence: string): string {
  return `${placeName(label, project)}. ${sentence}`;
}
