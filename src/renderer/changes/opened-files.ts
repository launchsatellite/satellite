import { changesLimits, type ChangedFile, type FileSides } from "../../shared/bridge-contract.ts";

type Listed = Pick<ChangedFile, "path" | "stamp" | "stamped" | "tracked" | "added" | "removed">;
interface Mark {
  shown: FileSides["kind"];
  file: Listed;
}
export type OpenedFiles = ReadonlyMap<string, ReadonlyMap<string, Mark>>;

const decidedByList = new Set<FileSides["kind"]>(["binary", "mode", "link"]);

function holds(mark: Mark | undefined, file: Listed): boolean {
  if (mark?.file.stamp !== file.stamp) return false;
  if (!decidedByList.has(mark.shown) || mark.file.tracked !== file.tracked) return true;
  return mark.file.added === file.added && mark.file.removed === file.removed;
}

export function markOpened(
  opened: OpenedFiles,
  place: string,
  file: Listed,
  shown: FileSides["kind"],
): OpenedFiles {
  const before = opened.get(place);
  const kept = before?.get(file.path);
  if (!file.stamped) return opened;
  const answer = kept?.shown === "text" && kept.file.stamp === file.stamp ? "text" : shown;
  if (kept?.shown === answer && kept.file === file) return opened;
  const paths = new Map(before);
  paths.delete(file.path);
  paths.set(file.path, { shown: answer, file });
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
