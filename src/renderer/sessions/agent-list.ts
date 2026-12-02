import type { ProjectView, PullRequestFound, WorkspaceRef } from "../../shared/bridge-contract.ts";
import { repeatedNames, shownParent } from "../../shared/project-names.ts";
import type { PullRequestNeeding } from "../inbox/inbox.ts";
import { workspaceLabel } from "../projects/use-projects.ts";
import { nothingBlocks } from "../pull-request/ready-rows.ts";
import type { PixelState } from "../ui/status-pixel.tsx";
import { pixelOf, type ShownStatus } from "./session-pixel.ts";
import { stopState } from "./stop-reasons.ts";
import type { SessionTab } from "./use-sessions.ts";

export type AgentGroup =
  "needs-you" | "nothing-blocks" | "working" | "running" | "done" | "resting";
export interface AgentItem {
  key: string;
  tab: string;
  terminalId: string;
  ref: WorkspaceRef;
  label: string;
  session: string;
  project: string;
  parent?: string;
  pixel: PixelState;
  group: AgentGroup;
  state: string;
  pullRequest: number | null;
  since: number;
  order: number;
  testKey: string;
}

export const agentGroups: readonly { group: AgentGroup; title: string; pixel: PixelState }[] = [
  { group: "needs-you", title: "Needs you", pixel: "needs-you" },
  { group: "nothing-blocks", title: "Nothing blocks", pixel: "ready" },
  { group: "working", title: "Working", pixel: "working" },
  { group: "running", title: "Running", pixel: "running" },
  { group: "done", title: "Done", pixel: "done" },
  { group: "resting", title: "Idle or stopped", pixel: "idle" },
];
export const statusWords: Record<ShownStatus, string> = {
  "needs-you": "Needs you",
  working: "Working",
  running: "Running",
  done: "Done",
  idle: "Idle",
  stopped: "Stopped",
};
const busy: readonly ShownStatus[] = ["needs-you", "working", "running"];
const groupOf: Record<ShownStatus, AgentGroup> = {
  "needs-you": "needs-you",
  working: "working",
  running: "running",
  done: "done",
  idle: "resting",
  stopped: "resting",
};

function stateWords({ agentName, status }: SessionTab): string {
  return status === "needs-you" ? `${agentName} needs you` : statusWords[status];
}

export function agentStateWords(tab: SessionTab): string {
  return stopState(tab) ?? stateWords(tab);
}

function placed(
  tab: SessionTab,
  found: PullRequestFound | null,
  needing: PullRequestNeeding | undefined,
): Pick<AgentItem, "group" | "state" | "pixel" | "since" | "order"> {
  if (tab.status !== "needs-you" && needing !== undefined) {
    return {
      group: "needs-you",
      state: "The pull request needs you",
      pixel: "needs-you",
      since: needing.at,
      order: needing.since,
    };
  }
  if (nothingBlocks(found) && !busy.includes(tab.status)) {
    return {
      group: "nothing-blocks",
      state: "Nothing blocks the merge",
      pixel: "ready",
      since: tab.since,
      order: tab.since,
    };
  }
  return {
    group: groupOf[tab.status],
    state: agentStateWords(tab),
    pixel: pixelOf(tab.status),
    since: tab.since,
    order: tab.status === "needs-you" ? (tab.needsSince ?? tab.since) : tab.since,
  };
}

export function agentList(
  tabs: readonly SessionTab[],
  projects: readonly ProjectView[],
  pullRequestFor: (ref: WorkspaceRef) => PullRequestFound | null,
  needing: readonly PullRequestNeeding[],
): AgentItem[] {
  const repeated = repeatedNames(projects);
  const items = projects.flatMap((project) =>
    project.workspaces.flatMap((workspace) => {
      const ref = { projectId: project.id, workspace: workspace.key };
      const found = pullRequestFor(ref);
      const need = needing.find(
        (entry) =>
          entry.workspace.projectId === project.id && entry.workspace.workspace === workspace.key,
      );
      return tabs
        .filter(
          (tab) =>
            tab.workspace.projectId === project.id && tab.workspace.workspace === workspace.key,
        )
        .map((tab): AgentItem => ({
          key: tab.key,
          tab: tab.key,
          terminalId: tab.terminalId,
          ref: tab.workspace,
          label: workspaceLabel(project, workspace),
          session: tab.name,
          project: project.name,
          parent: shownParent(project, repeated),
          pullRequest: found?.number ?? null,
          testKey: `${workspace.name ?? "main"}-${String(tab.number)}`,
          ...placed(tab, found, need),
        }));
    }),
  );
  const order = agentGroups.map(({ group }) => group);
  return items
    .map((item, place) => ({ item, place }))
    .sort(
      (a, b) =>
        order.indexOf(a.item.group) - order.indexOf(b.item.group) ||
        (a.item.group === "needs-you" ? a.item.order - b.item.order : 0) ||
        a.place - b.place,
    )
    .map(({ item }) => item);
}
