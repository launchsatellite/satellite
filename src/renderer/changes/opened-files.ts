import { changesLimits, type ChangedFile } from "../../shared/bridge-contract.ts";

interface Mark {
  stamp: string;
  uncounted: boolean;
}
export type OpenedFiles = ReadonlyMap<string, ReadonlyMap<string, Mark>>;
type Listed = Pick<ChangedFile, "path" | "stamp" | "stamped" | "added">;

function holds(mark: Mark | undefined, file: Listed): boolean {
  return mark?.stamp === file.stamp && !(mark.uncounted && file.added !== null);
}

export function markOpened(
  opened: OpenedFiles,
  place: string,
  file: Listed,
  binary: boolean,
): OpenedFiles {
  const before = opened.get(place);
  const uncounted = binary && file.added === null;
  const kept = before?.get(file.path);
  if (!file.stamped || (kept?.stamp === file.stamp && kept.uncounted === uncounted)) return opened;
  const paths = new Map(before);
  paths.delete(file.path);
  paths.set(file.path, { stamp: file.stamp, uncounted });
  const oldest = paths.keys().next().value;
  if (paths.size > changesLimits.files && oldest !== undefined) paths.delete(oldest);
  return new Map(opened).set(place, paths);
}

export function isUnopened(
  opened: OpenedFiles,
  place: string,
  file: Listed,
  seenInFront: boolean,
): boolean {
  if (!file.stamped) return true;
  return !seenInFront && !holds(opened.get(place)?.get(file.path), file);
}
