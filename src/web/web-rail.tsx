import type { ReactNode } from "react";
import { CloudPanel, CloudSummary } from "../renderer/cloud/cloud-panel.tsx";
import type { CopyAct } from "../renderer/cloud/cloud-words.ts";
import type { Processes } from "../renderer/processes/use-processes.ts";
import { RunningPanel, RunningSummary } from "../renderer/processes/running-panel.tsx";
import { workspaceGroups } from "../renderer/projects/workspace-groups.ts";
import { WorktreesPanel, WorktreesSummary } from "../renderer/projects/worktrees-panel.tsx";
import type { PanelView } from "../renderer/rail/panel.tsx";
import { panelIds } from "../renderer/rail/rail-panels.ts";
import { Rail } from "../renderer/rail/rail.tsx";
import { workspaceTab } from "../renderer/rail/rail-tabs.tsx";
import type { RailPanels } from "../renderer/rail/use-rail-panels.ts";
import type { Sessions } from "../renderer/sessions/use-sessions.ts";
import type { CloudCopyView, ProjectView, WorkspaceRef } from "../shared/bridge-contract.ts";
import { webFrame } from "./web-frame.ts";

export interface WebRailProps {
  readonly copy: CloudCopyView;
  readonly project: ProjectView;
  readonly here: WorkspaceRef | null;
  readonly place: string;
  readonly holder: { readonly label: string; readonly onGo: () => void } | null;
  readonly panels: RailPanels;
  readonly sessions: Sessions;
  readonly processes: Processes;
  readonly reads: readonly (PanelView | false)[];
  readonly onAct: (act: CopyAct) => void;
  readonly onKeep: () => void;
  readonly onSettings: () => void;
  readonly settings: ReactNode;
  readonly onSelect: (ref: WorkspaceRef) => void;
}

function placePanels(
  { project, panels, sessions, processes, onSelect }: WebRailProps,
  here: WorkspaceRef,
): (PanelView | false)[] {
  const nested =
    workspaceGroups(project.workspaces).find(({ workspace }) => workspace.key === here.workspace)
      ?.nested ?? [];
  const needing = nested.filter(({ key }) => sessions.pixelFor(project.id, key) === "needs-you");
  const rows = processes.rowsOf(here);
  const more = processes.moreOf(here);
  const problem = processes.stopProblemOf(here);
  return [
    nested.length > 0 && {
      id: "worktrees",
      count: String(nested.length),
      summary: <WorktreesSummary needing={needing.length} />,
      body: panels.isOpen("worktrees") && (
        <WorktreesPanel
          project={project}
          worktrees={nested}
          pixelFor={sessions.pixelFor}
          pullRequestFor={() => null}
          hasSession={(ref) => sessions.agentsOf(ref).length > 0}
          onOpen={onSelect}
        />
      ),
    },
    (rows.length > 0 || problem !== null) && {
      id: "running",
      count: String(rows.length + more),
      summary: <RunningSummary rows={rows} />,
      body: panels.isOpen("running") && (
        <RunningPanel
          rows={rows}
          more={more}
          inCopy
          sessionName={(id) => sessions.all.find(({ terminalId }) => terminalId === id)?.name}
          stopping={processes.stopping}
          problem={problem ?? processes.readProblem}
          onStop={processes.stop}
          onPort={() => undefined}
        />
      ),
    },
  ];
}

export function WebRail(props: WebRailProps) {
  const { copy, here, place, holder, panels, sessions, reads, onAct, onKeep } = props;
  const every: (PanelView | false)[] = [
    {
      id: "cloud",
      summary: <CloudSummary copy={copy} />,
      body: panels.isOpen("cloud") && (
        <CloudPanel
          copy={copy}
          onAct={onAct}
          onKeep={onKeep}
          onSettings={copy.repository === null ? undefined : props.onSettings}
          settings={props.settings}
        />
      ),
    },
    ...reads,
    ...(here === null ? [] : placePanels(props, here)),
  ];
  const views = every.filter((view) => view !== false);
  return (
    <Rail
      {...{ tabs: [], tab: workspaceTab, onTab: () => undefined, viewPane: null }}
      frame={webFrame}
      frameLeft={0}
      folded={false}
      open
      needsYou={here !== null && sessions.pixelFor(here.projectId, here.workspace) === "needs-you"}
      holder={holder}
      title={copy.repository === null ? "Deck" : "Workspace"}
      place={place}
      settled={panels.settled}
      views={views.toSorted((a, b) => panelIds.indexOf(a.id) - panelIds.indexOf(b.id))}
      panels={panels}
    />
  );
}
