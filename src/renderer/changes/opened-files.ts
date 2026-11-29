import { changesLimits, type ChangedFile } from "../../shared/bridge-contract.ts";

export type OpenedFiles = ReadonlyMap<string, ReadonlyMap<string, string>>;
type Stamped = Pick<ChangedFile, "path" | "stamp" | "stamped">;

export function markOpened(opened: OpenedFiles, place: string, file: Stamped): OpenedFiles {
  const before = opened.get(place);
  if (!file.stamped || before?.get(file.path) === file.stamp) return opened;
  const paths = new Map(before);
  paths.delete(file.path);
  paths.set(file.path, file.stamp);
  const oldest = paths.keys().next().value;
  if (paths.size > changesLimits.files && oldest !== undefined) paths.delete(oldest);
  return new Map(opened).set(place, paths);
}

export function isUnopened(
  opened: OpenedFiles,
  place: string,
  file: Stamped,
  seenInFront: boolean,
): boolean {
  if (!file.stamped) return true;
  return !seenInFront && opened.get(place)?.get(file.path) !== file.stamp;
}
