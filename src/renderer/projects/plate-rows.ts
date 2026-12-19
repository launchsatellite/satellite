import type { WorkspaceView } from "../../shared/bridge-contract.ts";

interface PlateRows<Row> {
  shown: Row[];
  merged: Row[];
  hidden: Row[];
}

export function plateRows<Row extends { workspace: WorkspaceView; current: boolean }>(
  rows: readonly Row[],
  isMerged: (row: Row) => boolean,
  open: boolean,
): PlateRows<Row> {
  const under = rows.filter(({ workspace }) => workspace.key !== "main");
  if (open) {
    const merged = under.filter(isMerged);
    return { shown: under.filter((row) => !isMerged(row)), merged, hidden: [] };
  }
  return {
    shown: under.filter(({ current }) => current),
    merged: [],
    hidden: under.filter(({ current }) => !current),
  };
}
