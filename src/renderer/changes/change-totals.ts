import type { ChangesList } from "../../shared/bridge-contract.ts";
import { isWhole } from "./change-words.ts";
import type { LineTotals } from "./line-counts.tsx";

interface Listed {
  list: ChangesList | undefined;
  error: string | null;
}

export function changeTotals(list: ChangesList | undefined): LineTotals | null {
  if (list?.changes.kind !== "files" || !isWhole(list)) return null;
  let added = 0;
  let removed = 0;
  for (const file of list.changes.files) {
    if (file.kind !== "text") continue;
    if (file.added === null || file.removed === null) return null;
    added += file.added;
    removed += file.removed;
  }
  return { added, removed };
}

function listHasChanges({ list, error }: Listed): boolean | undefined {
  if (error !== null) return true;
  if (list === undefined) return undefined;
  if (list.changes.kind === "unavailable") return list.changes.reason !== "main-workspace";
  return list.changes.files.length > 0 || !isWhole(list);
}

export function hasChanges(branch: Listed, uncommitted: Listed): boolean | undefined {
  const known = [listHasChanges(branch), listHasChanges(uncommitted)];
  if (known.includes(true)) return true;
  return known.includes(undefined) ? undefined : false;
}

export function branchIsCalm(branch: Listed): boolean {
  return listHasChanges(branch) === false;
}
