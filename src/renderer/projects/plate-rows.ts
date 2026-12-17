import type { WorkspaceView } from "../../shared/bridge-contract.ts";

export interface PlateRows<Row> {
  rows: Row[];
  merged: Row[];
}

export function plateRows<Row extends { workspace: WorkspaceView }>(
  rows: readonly Row[],
  isMerged: (row: Row) => boolean,
): PlateRows<Row> {
  const under = rows.filter(({ workspace }) => workspace.key !== "main");
  return { rows: under.filter((row) => !isMerged(row)), merged: under.filter(isMerged) };
}

export function placesOfWork(sessions: number, workspaces: number): number {
  return sessions + Math.max(0, workspaces - 1);
}
