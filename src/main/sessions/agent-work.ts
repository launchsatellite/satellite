import { posix, win32 } from "node:path";
import type { WorkspaceKey } from "../../shared/bridge-contract.ts";
import { isFullyQualified, isInsidePath, samePath } from "../platform/paths.ts";
import type { WorkspaceFolder } from "../workspaces/worktree-nesting.ts";

export interface AgentPlace {
  readonly workspace: WorkspaceKey;
  readonly active: boolean;
  readonly at: number;
  readonly placedAt: number;
  readonly file: string | null;
}
export interface WorkPlace {
  readonly workspace: WorkspaceKey;
  readonly active: boolean;
  readonly at: number;
  readonly file: string | null;
}
export type AgentWork = ReadonlyMap<string, AgentPlace>;

export const pathLimit = 4096;
const restingLimit = 16;
export const placeLimit = 64;

export function workspaceAt(
  folders: readonly WorkspaceFolder[],
  own: WorkspaceKey,
  path: string,
  platform: NodeJS.Platform = process.platform,
): { workspace: WorkspaceKey; file: string } | undefined {
  if (path.length === 0 || path.length > pathLimit || !isFullyQualified(path, platform)) {
    return undefined;
  }
  const deepest = folders
    .filter((folder) => isInsidePath(folder.path, path, platform))
    .reduce<WorkspaceFolder | undefined>(
      (best, folder) =>
        best === undefined || folder.path.length > best.path.length ? folder : best,
      undefined,
    );
  if (deepest === undefined || deepest.key === own) return undefined;
  if (samePath(deepest.path, path, platform)) return { workspace: deepest.key, file: "" };
  const paths = platform === "win32" ? win32 : posix;
  const file = paths.relative(deepest.path, path);
  const climbs = file === ".." || file.startsWith(`..${paths.sep}`) || paths.isAbsolute(file);
  return { workspace: deepest.key, file: climbs ? "" : file };
}

function pruned(next: Map<string, AgentPlace>): AgentWork {
  const resting = [...next]
    .filter(([, place]) => !place.active)
    .toSorted(([, a], [, b]) => a.at - b.at);
  for (const [agent] of resting.slice(0, Math.max(0, resting.length - restingLimit))) {
    next.delete(agent);
  }
  while (next.size > placeLimit) {
    const oldest = next.keys().next().value;
    if (oldest === undefined) break;
    next.delete(oldest);
  }
  return next;
}

export function placed(
  work: AgentWork,
  agent: string,
  workspace: WorkspaceKey,
  file: string | null,
  at: number,
): AgentWork {
  const next = new Map(work);
  next.delete(agent);
  next.set(agent, { workspace, active: true, at, placedAt: at, file: file === "" ? null : file });
  return pruned(next);
}

export function rested(work: AgentWork, agent: string, at: number): AgentWork {
  const place = work.get(agent);
  if (place?.active !== true) return work;
  return pruned(new Map(work).set(agent, { ...place, active: false, at }));
}

export function allRested(work: AgentWork, at: number): AgentWork {
  if (![...work.values()].some(({ active }) => active)) return work;
  const next = new Map<string, AgentPlace>();
  for (const [agent, place] of work)
    next.set(agent, place.active ? { ...place, active: false, at } : place);
  return pruned(next);
}

export function workPlaces(work: AgentWork): WorkPlace[] {
  const byWorkspace = new Map<WorkspaceKey, AgentPlace[]>();
  for (const place of work.values()) {
    byWorkspace.set(place.workspace, [...(byWorkspace.get(place.workspace) ?? []), place]);
  }
  return [...byWorkspace].map(([workspace, places]) => {
    const latest = places.reduce((best, place) => (place.placedAt >= best.placedAt ? place : best));
    const active = places.some((place) => place.active);
    const at = active ? latest.placedAt : Math.max(...places.map((place) => place.at));
    return { workspace, active, at, file: latest.file };
  });
}
