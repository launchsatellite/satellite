import type { WorkspaceKey, WorkspaceRef } from "../../shared/bridge-contract.ts";

export interface WorkPlace {
  workspace: WorkspaceKey;
  active: boolean;
  at: number;
  file: string | null;
}
export interface AgentHere<Tab> {
  tab: Tab;
  active: boolean;
  at: number;
  file: string | null;
}

export function agentHere<Tab extends { terminalId: string; workspace: WorkspaceRef }>(
  tabs: readonly Tab[],
  work: ReadonlyMap<string, readonly WorkPlace[]>,
  ref: WorkspaceRef,
): AgentHere<Tab> | undefined {
  let best: AgentHere<Tab> | undefined;
  for (const tab of tabs) {
    if (tab.workspace.projectId !== ref.projectId) continue;
    for (const place of work.get(tab.terminalId) ?? []) {
      if (place.workspace !== ref.workspace) continue;
      const better =
        best === undefined ||
        (place.active && !best.active) ||
        (place.active === best.active && place.at > best.at);
      if (better) best = { tab, active: place.active, at: place.at, file: place.file };
    }
  }
  return best;
}

export function ageWords(ms: number): string {
  const seconds = Math.max(1, Math.floor(ms / 1000));
  const [count, unit] =
    seconds < 60
      ? [seconds, "second"]
      : seconds < 3600
        ? [Math.floor(seconds / 60), "minute"]
        : seconds < 86_400
          ? [Math.floor(seconds / 3600), "hour"]
          : [Math.floor(seconds / 86_400), "day"];
  return `${String(count)} ${unit}${count === 1 ? "" : "s"}`;
}
