import type { ChangesView } from "../../shared/bridge-contract.ts";
import { holdsHiddenText } from "../../shared/prompt-text.ts";
import { visibleText } from "../../shared/visible-text.ts";
import type { DiffSide } from "../diff/read-only-editor.tsx";
import { pastedText } from "../terminal/pasted-text.ts";

export interface ReviewNote {
  id: string;
  view: ChangesView;
  base: string | null;
  file: string;
  path: string;
  side: DiffSide;
  start: number;
  end: number;
  text: string;
  seen: { version: string; text: string };
  checked: string;
  changed: boolean;
}

export interface NotesFolder {
  folder: string;
  branch: string | null;
}

export const reviewLimits = { notes: 50, chars: 4000 } as const;

export const changedSentence = "The file changed since this note";

export const hiddenNameSentence =
  "Satellite can't note a file whose name holds a hidden character. Ask your agent about it in your own words.";

export function linesWords({ start, end }: Pick<ReviewNote, "start" | "end">): string {
  return start === end ? `line ${String(start)}` : `lines ${String(start)} to ${String(end)}`;
}

function sideWords({ side, view, base }: ReviewNote): string {
  if (side === "modified") return "after the change";
  if (view === "uncommitted") return "before the change, as in the last commit";
  return base === null ? "before the change" : `before the change, as on ${visibleText(base)}`;
}

function wordsOf(text: string): string {
  return pastedText(text)
    .trim()
    .split(/\r\n|\r|\n/u)
    .map((line) => `   ${line}`.trimEnd())
    .join("\n");
}

function heading(folder: NotesFolder | null): string {
  if (folder === null) return "Review notes on the changes in this folder.";
  const branch = folder.branch === null ? "" : `, branch ${visibleText(folder.branch)}`;
  return `Review notes on the changes in the worktree at ${visibleText(folder.folder)}${branch}. Paths are relative to it.`;
}

export function notablePath(path: string): boolean {
  return path !== "" && !holdsHiddenText(path);
}

export function reviewPaste(notes: readonly ReviewNote[], folder: NotesFolder | null): string {
  const listed = notes
    .slice(0, reviewLimits.notes)
    .filter((note) => notablePath(note.path))
    .map(
      (note, index) =>
        `${String(index + 1)}. ${note.path}, ${linesWords(note)}, ${sideWords(note)}${note.changed ? `. ${changedSentence}.` : ""}\n${wordsOf(note.text)}`,
    );
  return `${heading(folder)}\n\n${listed.join("\n\n")}`;
}
