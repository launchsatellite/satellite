import type { ChangesList, ChangesView, FileRead } from "../../shared/bridge-contract.ts";
import { stampedSides } from "../../shared/change-stamp.ts";
import { isWhole } from "./change-words.ts";
import type { ReviewNote } from "./review-paste.ts";

export type NoteLists = Record<ChangesView, ChangesList | undefined>;

const unlisted = "unlisted";
const unreadKinds = new Set(["same", "changing", "hung", "unreadable"]);

function sameText(one: string, other: string): boolean {
  return one.replaceAll("\r\n", "\n") === other.replaceAll("\r\n", "\n");
}

export function noteVersion(
  { side, view, file }: Pick<ReviewNote, "side" | "view" | "file">,
  lists: NoteLists,
): string | undefined {
  const onDisk = lists.branch?.changes.kind === "files" ? "branch" : "uncommitted";
  const list = lists[side === "original" ? view : onDisk];
  if (list?.changes.kind !== "files") return undefined;
  const listed = list.changes.files.find(({ path }) => path === file);
  if (listed !== undefined) return stampedSides(listed.stamp)[side];
  return isWhole(list) ? unlisted : undefined;
}

export async function noteChanged(
  { side, path, seen }: Pick<ReviewNote, "side" | "path" | "seen">,
  version: string,
  read: (path: string) => Promise<FileRead | undefined>,
): Promise<boolean | undefined> {
  if (version === seen.version) return false;
  if (side === "original" && version !== unlisted) return true;
  const file = await read(path);
  if (file === undefined || unreadKinds.has(file.kind)) return undefined;
  return file.kind !== "text" || !sameText(file.text, seen.text);
}
