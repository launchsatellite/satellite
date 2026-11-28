import type { WorkspaceKey } from "../../shared/bridge-contract.ts";
import { isInsidePath, samePath } from "../platform/paths.ts";

export interface WorkspaceFolder {
  key: WorkspaceKey;
  path: string;
}

function holder(parents: readonly WorkspaceFolder[], path: string): WorkspaceFolder | undefined {
  return parents
    .filter((parent) => !samePath(parent.path, path) && isInsidePath(parent.path, path))
    .reduce<WorkspaceFolder | undefined>(
      (deepest, parent) =>
        deepest === undefined || parent.path.length > deepest.path.length ? parent : deepest,
      undefined,
    );
}

export function nestedIn(
  own: readonly WorkspaceFolder[],
  outside: readonly WorkspaceFolder[],
): Map<WorkspaceKey, WorkspaceKey> {
  const parents = [...own];
  const nested = new Map<WorkspaceKey, WorkspaceKey>();
  for (const folder of outside.toSorted((a, b) => a.path.length - b.path.length)) {
    const parent = holder(parents, folder.path);
    if (parent === undefined) parents.push(folder);
    else nested.set(folder.key, parent.key);
  }
  return nested;
}
