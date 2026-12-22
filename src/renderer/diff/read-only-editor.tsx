import { editor } from "monaco-editor/editor/editor.api";
import { revealLines, type RevealedRange } from "../../shared/visible-text.ts";
import { AmbiguousCharacters } from "monaco-editor/base/common/strings";
import { drawnColumns } from "./read-only-options.ts";
import { changeAnchors, stepChange, type ChangeStep, type SideChange } from "./change-steps.ts";
import { confusableColumns, lookAlikeColumns, type ColumnRange } from "./look-alikes.ts";

export type DiffSide = "original" | "modified";

export interface NoteLines {
  side: DiffSide;
  start: number;
  end: number;
}

export type StepEdge = "stay" | "leave" | "enter";

export type RevealLines = (side: editor.ICodeEditor, first: number, last: number) => void;

export interface DiffHandle {
  ready(run: () => void): void;
  focus(): void;
  step(direction: 1 | -1, edge: StepEdge): ChangeStep | null;
  lines(): NoteLines | null;
  reveal(lines: NoteLines): void;
}

export const revealInEditor: RevealLines = (side, first, last) => {
  side.revealLinesInCenterIfOutsideViewport(first, last);
};
const noBracketColours = { enabled: false, independentColorPoolPerBracketType: false };
const longLineSentence =
  "A changed line here runs past 10,000 characters, so the diff shows only its start.";
const longFileLineSentence =
  "A line here runs past 10,000 characters, so the file shows only its start.";
const confusables = AmbiguousCharacters.getInstance(new Set());
const revealedMarks = 10_000;
const lineTargets = new Set([
  editor.MouseTargetType.GUTTER_GLYPH_MARGIN,
  editor.MouseTargetType.GUTTER_LINE_NUMBERS,
  editor.MouseTargetType.GUTTER_LINE_DECORATIONS,
  editor.MouseTargetType.CONTENT_TEXT,
  editor.MouseTargetType.CONTENT_EMPTY,
]);

export function plainModel(text: string, language: string) {
  const { text: shown, revealed } = revealLines(text);
  const model = editor.createModel(shown, language);
  model.updateOptions({ bracketColorizationOptions: noBracketColours });
  return { model, revealed };
}

function markedColumns(line: string): ColumnRange[] {
  const marked = new Map<number, ColumnRange>();
  const found = [
    ...lookAlikeColumns(line),
    ...confusableColumns(line, (point) => confusables.isAmbiguous(point)),
  ];
  for (const range of found) if (range.start <= drawnColumns) marked.set(range.start, range);
  return [...marked.values()];
}

function columnMark(line: number, { start, end }: ColumnRange, inlineClassName: string) {
  return {
    range: { startLineNumber: line, startColumn: start, endLineNumber: line, endColumn: end },
    options: { inlineClassName },
  };
}

export function lineMarks(
  model: editor.ITextModel,
  lines: readonly number[],
  revealed: readonly RevealedRange[],
) {
  const marked = new Set(lines);
  const shownRevealed = revealed
    .filter((range) => marked.has(range.line))
    .slice(0, revealedMarks)
    .map((range) => columnMark(range.line, range, "revealed"));
  const lookAlikes = lines.flatMap((line) =>
    markedColumns(model.getLineContent(line)).map((range) => columnMark(line, range, "look-alike")),
  );
  return [...shownRevealed, ...lookAlikes];
}

export function gitLineCount(model: editor.ITextModel): number {
  const last = model.getLineCount();
  return last - (model.getLineLength(last) === 0 ? 1 : 0);
}

export function stepTo(
  sideEditor: editor.ICodeEditor,
  changes: readonly SideChange[],
  moved: boolean,
  direction: 1 | -1,
  edge: StepEdge,
  reveal: RevealLines,
): ChangeStep | null {
  const model = sideEditor.getModel();
  if (model === null) return null;
  const lastLine = model.getLineCount();
  const caret = moved ? (sideEditor.getPosition()?.lineNumber ?? 0) : 0;
  const line = edge === "enter" ? (direction === 1 ? 0 : lastLine + 1) : caret;
  const step = stepChange(changeAnchors(changes, lastLine), line, direction);
  if (step === null) return null;
  const isPast = direction === 1 ? Math.min(step.line, lastLine) <= line : step.line >= line;
  if (edge === "leave" && isPast) return null;
  const change = changes[step.index];
  const removal = change?.end === 0;
  const first = removal ? Math.max(1, change.start) : step.line;
  const last = removal ? step.line : Math.max(step.line, Math.min(change?.end ?? 0, lastLine));
  sideEditor.setPosition({ lineNumber: step.line, column: 1 });
  reveal(sideEditor, first, last);
  return step;
}

export function isZone(type: editor.MouseTargetType): boolean {
  return (
    type === editor.MouseTargetType.GUTTER_VIEW_ZONE ||
    type === editor.MouseTargetType.CONTENT_VIEW_ZONE
  );
}

export function pointsAtLine(
  sideEditor: editor.ICodeEditor,
  { type, position }: editor.IMouseTarget,
): boolean {
  if (!lineTargets.has(type) || position === null) return false;
  const selection = sideEditor.getSelection();
  const line = position.lineNumber;
  if (selection === null || line < selection.startLineNumber || line > selection.endLineNumber) {
    sideEditor.setPosition(position);
  }
  return true;
}

export function chosenLines(
  sideEditor: editor.ICodeEditor,
  side: DiffSide,
  pointed: boolean,
): NoteLines | null {
  const model = sideEditor.getModel();
  const selection = sideEditor.getSelection();
  if (model === null || selection === null || !pointed) return null;
  const last = gitLineCount(model);
  if (selection.startLineNumber > last) return null;
  const throughNext =
    selection.endColumn === 1 && selection.endLineNumber > selection.startLineNumber;
  const end = selection.endLineNumber - (throughNext ? 1 : 0);
  return {
    side,
    start: selection.startLineNumber,
    end: Math.min(end, last),
  };
}

export function revealNoted(
  sideEditor: editor.ICodeEditor,
  lines: NoteLines,
  reveal: RevealLines,
): void {
  const model = sideEditor.getModel();
  if (model === null) return;
  const last = model.getLineCount();
  const start = Math.min(Math.max(lines.start, 1), last);
  const end = Math.min(Math.max(lines.end, start), last);
  sideEditor.setSelection({
    startLineNumber: start,
    startColumn: 1,
    endLineNumber: end,
    endColumn: model.getLineMaxColumn(end),
  });
  reveal(sideEditor, start, end);
}

export function notedMarks(noted: readonly NoteLines[], side: DiffSide) {
  return noted
    .filter((lines) => lines.side === side)
    .map(({ start, end }) => ({
      range: { startLineNumber: start, startColumn: 1, endLineNumber: end, endColumn: 1 },
      options: {
        isWholeLine: true,
        linesDecorationsClassName: "review-noted",
        lineNumberClassName: "review-noted-number",
      },
    }));
}

export function CutShort({ shown, plain = false }: { shown: boolean; plain?: boolean }) {
  if (!shown) return null;
  return (
    <p
      data-testid="diff-cut-short"
      className="flex-none border-b border-line px-3 py-2 text-[12px] text-fg2"
    >
      {plain ? longFileLineSentence : longLineSentence}
    </p>
  );
}
