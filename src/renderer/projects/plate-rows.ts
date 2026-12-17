import type { WorkspaceKey, WorkspaceView } from "../../shared/bridge-contract.ts";

export interface PlateRows<Row> {
  rows: Row[];
  merged: Row[];
}

export function plateRows<Row extends { workspace: WorkspaceView }>(
  rows: readonly Row[],
  isMerged: (row: Row) => boolean,
  selected: WorkspaceKey | undefined,
): PlateRows<Row> {
  const under = rows.filter(({ workspace }) => workspace.key !== "main");
  const folds = (row: Row) => row.workspace.key !== selected && isMerged(row);
  return { rows: under.filter((row) => !folds(row)), merged: under.filter(folds) };
}

export function placesOfWork(sessions: number, workspaces: number): number {
  return sessions + Math.max(0, workspaces - 1);
}
