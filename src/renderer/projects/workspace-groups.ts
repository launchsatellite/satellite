import type { WorkspaceView } from "../../shared/bridge-contract.ts";

export interface WorkspaceGroup {
  workspace: WorkspaceView;
  nested: WorkspaceView[];
}

export function holderOf(
  workspaces: readonly WorkspaceView[],
  workspace: WorkspaceView,
): WorkspaceView | undefined {
  if (workspace.inside === null || workspace.inside === workspace.key) return undefined;
  return workspaces.find(({ key, inside }) => key === workspace.inside && inside === null);
}

export function workspaceGroups(workspaces: readonly WorkspaceView[]): WorkspaceGroup[] {
  return workspaces
    .filter((workspace) => holderOf(workspaces, workspace) === undefined)
    .map((workspace) => ({
      workspace,
      nested: workspaces.filter((each) => holderOf(workspaces, each) === workspace),
    }));
}
