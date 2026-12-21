import { editor } from "monaco-editor/editor/editor.api";
import "monaco-editor/features/codicon/register";
import "monaco-editor/features/diffEditor/register";
import "monaco-editor/languages/definitions/register.all";
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import type { RevealedRange } from "../../shared/visible-text.ts";
import { onThemeChange } from "../ui/shown-theme.ts";
import { diffLanguage } from "./diff-language.ts";
import { applyMonacoTheme } from "./monaco-environment.ts";
import {
  CutShort,
  chosenLines,
  lineMarks,
  notedMarks,
  plainModel,
  revealNoted,
  stepTo,
  type DiffHandle,
  type DiffSide,
  type NoteLines,
} from "./read-only-editor.tsx";
import { drawnColumns, readOnlyOptions } from "./read-only-options.ts";

interface DiffViewProps {
  original: string;
  modified: string;
  path: string;
  inline: boolean;
  labels: { original: string; modified: string };
  noted: readonly NoteLines[];
  handle: Ref<DiffHandle>;
  onMoved: () => void;
}

function changedLines(created: editor.IStandaloneDiffEditor, side: DiffSide): number[] {
  const lines: number[] = [];
  for (const change of created.getLineChanges() ?? []) {
    const start =
      side === "original" ? change.originalStartLineNumber : change.modifiedStartLineNumber;
    const end = side === "original" ? change.originalEndLineNumber : change.modifiedEndLineNumber;
    for (let line = Math.max(start, 1); line <= end; line += 1) lines.push(line);
  }
  return lines;
}

function modifiedLineOf(created: editor.IStandaloneDiffEditor, line: number): number {
  let shift = 0;
  for (const change of created.getLineChanges() ?? []) {
    const originalLast = change.originalEndLineNumber || change.originalStartLineNumber;
    const modifiedLast = change.modifiedEndLineNumber || change.modifiedStartLineNumber;
    const removed = change.originalEndLineNumber > 0;
    if (removed && line >= change.originalStartLineNumber && line <= originalLast) {
      return Math.max(change.modifiedStartLineNumber, 1);
    }
    if (originalLast < line) shift = modifiedLast - originalLast;
  }
  return Math.max(line + shift, 1);
}

export function DiffView({
  original,
  modified,
  path,
  inline,
  labels,
  noted,
  handle,
  onMoved,
}: DiffViewProps) {
  const stepping = useRef(false);
  const moved = useRef(onMoved);
  useEffect(() => {
    moved.current = onMoved;
  }, [onMoved]);
  const host = useRef<HTMLDivElement>(null);
  const diffEditor = useRef<editor.IStandaloneDiffEditor>(null);
  const shownPath = useRef<string>(null);
  const stepped = useRef(false);
  const focusedSide = useRef<DiffSide>("modified");
  const pointed = useRef(false);
  const notes = useRef<Record<DiffSide, editor.IEditorDecorationsCollection> | null>(null);
  const pendingView = useRef<editor.IDiffEditorViewState>(null);
  const revealed = useRef<Record<DiffSide, RevealedRange[]>>({ original: [], modified: [] });
  const [cutShort, setCutShort] = useState(false);

  useImperativeHandle(
    handle,
    () => ({
      step: (direction) => {
        const created = diffEditor.current;
        if (created === null) return null;
        const side = inline ? "modified" : focusedSide.current;
        const changes = (created.getLineChanges() ?? []).map((change) =>
          side === "original"
            ? { start: change.originalStartLineNumber, end: change.originalEndLineNumber }
            : { start: change.modifiedStartLineNumber, end: change.modifiedEndLineNumber },
        );
        stepping.current = true;
        const step = stepTo(
          side === "original" ? created.getOriginalEditor() : created.getModifiedEditor(),
          changes,
          stepped.current,
          direction,
        );
        stepping.current = false;
        if (step !== null) {
          stepped.current = true;
          pointed.current = true;
        }
        return step;
      },
      lines: () => {
        const created = diffEditor.current;
        if (created === null) return null;
        const side = inline ? "modified" : focusedSide.current;
        const sideEditor =
          side === "original" ? created.getOriginalEditor() : created.getModifiedEditor();
        return chosenLines(sideEditor, side, pointed.current);
      },
      reveal: (lines) => {
        const created = diffEditor.current;
        if (created === null) return;
        if (inline && lines.side === "original") {
          pointed.current = true;
          revealNoted(created.getModifiedEditor(), {
            side: "modified",
            start: modifiedLineOf(created, lines.start),
            end: modifiedLineOf(created, lines.end),
          });
          return;
        }
        const sideEditor =
          lines.side === "original" ? created.getOriginalEditor() : created.getModifiedEditor();
        focusedSide.current = lines.side;
        pointed.current = true;
        revealNoted(sideEditor, lines);
      },
    }),
    [inline],
  );

  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    applyMonacoTheme();
    const created = editor.createDiffEditor(element, {
      ...readOnlyOptions,
      originalEditable: false,
      useInlineViewWhenSpaceIsLimited: false,
      renderGutterMenu: false,
      renderOverviewRuler: false,
      renderIndicators: true,
      hideUnchangedRegions: {
        enabled: true,
        contextLineCount: 3,
        minimumLineCount: 3,
        revealLineCount: 20,
      },
      maxComputationTime: 5000,
      diffAlgorithm: "advanced",
      ignoreTrimWhitespace: false,
    });
    diffEditor.current = created;
    created.getOriginalEditor().onDidFocusEditorText(() => {
      focusedSide.current = "original";
    });
    created.getModifiedEditor().onDidFocusEditorText(() => {
      focusedSide.current = "modified";
    });
    for (const sideEditor of [created.getOriginalEditor(), created.getModifiedEditor()]) {
      sideEditor.onMouseDown(() => {
        stepped.current = true;
        pointed.current = true;
      });
      sideEditor.onDidChangeCursorPosition(() => {
        if (!stepping.current) moved.current();
      });
      sideEditor.onDidChangeCursorSelection((event) => {
        if (event.source === "keyboard") pointed.current = true;
      });
    }
    const sides = {
      original: created.getOriginalEditor(),
      modified: created.getModifiedEditor(),
    };
    const marks = {
      original: sides.original.createDecorationsCollection(),
      modified: sides.modified.createDecorationsCollection(),
    };
    notes.current = {
      original: sides.original.createDecorationsCollection(),
      modified: sides.modified.createDecorationsCollection(),
    };
    created.onDidUpdateDiff(() => {
      const viewState = pendingView.current;
      pendingView.current = null;
      if (viewState !== null) created.restoreViewState(viewState);
      let long = false;
      for (const side of ["original", "modified"] as const) {
        const model = sides[side].getModel();
        if (model === null) continue;
        const lines = changedLines(created, side);
        long ||= lines.some((line) => model.getLineMaxColumn(line) > drawnColumns);
        marks[side].set(lineMarks(model, lines, revealed.current[side]));
      }
      setCutShort(long);
    });

    const stopTheme = onThemeChange(applyMonacoTheme);

    return () => {
      stopTheme();
      const model = created.getModel();
      created.dispose();
      model?.original.dispose();
      model?.modified.dispose();
      diffEditor.current = null;
      notes.current = null;
      shownPath.current = null;
    };
  }, []);

  useEffect(() => {
    const created = diffEditor.current;
    if (created === null) return;
    created.updateOptions({ renderSideBySide: !inline });
    created.getOriginalEditor().updateOptions({ ariaLabel: labels.original });
    created.getModifiedEditor().updateOptions({ ariaLabel: labels.modified });
  }, [inline, labels.original, labels.modified]);

  useEffect(() => {
    const created = diffEditor.current;
    if (created === null) return;
    const previous = created.getModel();
    pendingView.current = shownPath.current === path ? created.saveViewState() : null;
    if (shownPath.current !== path) {
      stepped.current = false;
      pointed.current = false;
    }
    const language = diffLanguage(path);
    const shown = {
      original: plainModel(original, language),
      modified: plainModel(modified, language),
    };
    revealed.current = { original: shown.original.revealed, modified: shown.modified.revealed };
    created.setModel({ original: shown.original.model, modified: shown.modified.model });
    shownPath.current = path;
    previous?.original.dispose();
    previous?.modified.dispose();
  }, [original, modified, path]);

  useEffect(() => {
    notes.current?.original.set(notedMarks(noted, "original"));
    notes.current?.modified.set(notedMarks(noted, "modified"));
  }, [noted, original, modified, path]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <CutShort shown={cutShort} />
      <div ref={host} data-testid="diff" className="min-h-0 flex-1" />
    </div>
  );
}
