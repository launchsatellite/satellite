import { editor, type Selection } from "monaco-editor/editor/editor.api";
import "monaco-editor/features/codicon/register";
import "monaco-editor/features/diffEditor/register";
import "monaco-editor/languages/definitions/register.all";
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import type { RevealedRange } from "../../shared/visible-text.ts";
import { onThemeChange } from "../ui/shown-theme.ts";
import { diffLanguage } from "./diff-language.ts";
import { applyMonacoTheme } from "./monaco-environment.ts";
import { flowOptions, joinFlow, type EditorFlow, type JoinedFlow } from "./editor-flow.ts";
import {
  CutShort,
  chosenLines,
  isZone,
  lineMarks,
  notedMarks,
  plainModel,
  pointsAtLine,
  revealInEditor,
  revealNoted,
  stepTo,
  type DiffHandle,
  type DiffSide,
  type NoteLines,
  type RevealLines,
} from "./read-only-editor.tsx";
import { drawnColumns, readOnlyOptions } from "./read-only-options.ts";

interface Pressed {
  side: DiffSide;
  anchor: number;
  line: number;
  selection: Selection | null;
}

interface DiffViewProps {
  original: string;
  modified: string;
  path: string;
  inline: boolean;
  labels: { original: string; modified: string };
  noted: readonly NoteLines[];
  handle: Ref<DiffHandle> | undefined;
  onMoved: () => void;
  flow?: EditorFlow | undefined;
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
      return change.modifiedStartLineNumber + (change.modifiedEndLineNumber === 0 ? 1 : 0);
    }
    if (originalLast < line) shift = modifiedLast - originalLast;
  }
  return Math.max(line + shift, 1);
}

function removedLineAt(
  created: editor.IStandaloneDiffEditor,
  { event }: editor.IEditorMouseEvent,
): number | null {
  const original = created.getOriginalEditor();
  const shownTop = original.getContainerDomNode().getBoundingClientRect().top;
  const offset = event.browserEvent.clientY - shownTop + original.getScrollTop();
  const height = original.getOption(editor.EditorOption.lineHeight);
  const line = changedLines(created, "original").find((removed) => {
    const top = original.getTopForLineNumber(removed);
    return offset >= top && offset < top + height;
  });
  return line ?? null;
}

function keepTopLine(main: editor.ICodeEditor, change: () => void): void {
  const top = main.getScrollTop();
  const line = top > 0 ? main.getVisibleRanges()[0]?.startLineNumber : undefined;
  const before = line === undefined ? 0 : main.getTopForLineNumber(line);
  change();
  if (line !== undefined) main.setScrollTop(top + main.getTopForLineNumber(line) - before);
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
  flow,
}: DiffViewProps) {
  const stepping = useRef(false);
  const moved = useRef(onMoved);
  useEffect(() => {
    moved.current = onMoved;
  }, [onMoved]);
  const host = useRef<HTMLDivElement>(null);
  const diffEditor = useRef<editor.IStandaloneDiffEditor>(null);
  const shownModel = useRef<editor.IDiffEditorViewModel>(null);
  const shownPath = useRef<string>(null);
  const stepped = useRef(false);
  const focusedSide = useRef<DiffSide>("modified");
  const pointed = useRef(false);
  const pressed = useRef<Pressed>(null);
  const removedFrom = useRef<number>(null);
  const shownInline = useRef(inline);
  const pendingRun = useRef<() => void>(null);
  const joined = useRef<JoinedFlow>(null);
  const notes = useRef<Record<DiffSide, editor.IEditorDecorationsCollection> | null>(null);
  const pendingView = useRef<editor.IDiffEditorViewState>(null);
  const revealed = useRef<Record<DiffSide, RevealedRange[]>>({ original: [], modified: [] });
  const [cutShort, setCutShort] = useState(false);

  const reveal = useCallback<RevealLines>((side, first, last) => {
    (joined.current?.bring ?? revealInEditor)(side, first, last);
  }, []);

  const choose = useCallback(
    (created: editor.IStandaloneDiffEditor, lines: NoteLines) => {
      if (shownInline.current && lines.side === "original") {
        created
          .getModifiedEditor()
          .setPosition({ lineNumber: modifiedLineOf(created, lines.start), column: 1 });
      }
      pressed.current = null;
      focusedSide.current = lines.side;
      pointed.current = true;
      revealNoted(
        lines.side === "original" ? created.getOriginalEditor() : created.getModifiedEditor(),
        lines,
        reveal,
      );
    },
    [reveal],
  );

  useImperativeHandle(
    handle,
    () => ({
      ready: (run) => {
        if (diffEditor.current?.getLineChanges() == null) pendingRun.current = run;
        else run();
      },
      focus: () => {
        const created = diffEditor.current;
        if (created === null) return;
        const side = focusedSide.current;
        const isOriginal = side === "original" && !inline;
        const target = isOriginal ? created.getOriginalEditor() : created.getModifiedEditor();
        if (joined.current === null) target.focus();
        else joined.current.focus(target);
        focusedSide.current = side;
      },
      step: (direction, edge) => {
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
          edge,
          reveal,
        );
        stepping.current = false;
        if (step !== null) {
          stepped.current = true;
          pointed.current = true;
          focusedSide.current = side;
          pressed.current = null;
        }
        return step;
      },
      lines: () => {
        const created = diffEditor.current;
        if (created === null || pendingView.current !== null) return null;
        const side = focusedSide.current;
        const sideEditor =
          side === "original" ? created.getOriginalEditor() : created.getModifiedEditor();
        const chosen = chosenLines(sideEditor, side, pointed.current);
        const press = pressed.current;
        if (chosen === null || press?.side !== side || press.selection === null) return chosen;
        if (sideEditor.getSelection()?.equalsSelection(press.selection) !== true) return chosen;
        return { ...chosen, end: Math.min(chosen.end, Math.max(press.anchor, press.line)) };
      },
      reveal: (lines) => {
        const created = diffEditor.current;
        if (created === null) return;
        if (created.getLineChanges() === null) {
          pendingRun.current = () => {
            choose(created, lines);
          };
        } else choose(created, lines);
      },
    }),
    [inline, choose, reveal],
  );

  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    applyMonacoTheme();
    const created = editor.createDiffEditor(element, {
      ...readOnlyOptions,
      ...(flow === undefined ? {} : flowOptions),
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
    for (const side of ["original", "modified"] as const) {
      const sideEditor =
        side === "original" ? created.getOriginalEditor() : created.getModifiedEditor();
      sideEditor.onMouseDown((event) => {
        removedFrom.current = null;
        if (pointsAtLine(sideEditor, event.target)) {
          stepped.current = true;
          pointed.current = true;
          focusedSide.current = side;
          const line = event.target.position?.lineNumber;
          const kept = pressed.current?.side === side ? pressed.current.anchor : undefined;
          const anchor = event.event.shiftKey ? kept : line;
          pressed.current =
            line === undefined || anchor === undefined
              ? null
              : { side, anchor, line, selection: null };
          return;
        }
        if (!isZone(event.target.type)) return;
        const line = shownInline.current ? removedLineAt(created, event) : null;
        const kept = created.getOriginalEditor().getSelection();
        const extending =
          event.event.shiftKey && pointed.current && focusedSide.current === "original";
        removedFrom.current =
          line !== null && extending && kept !== null ? kept.startLineNumber : line;
        pointed.current = false;
        pressed.current = null;
      });
      sideEditor.onMouseUp((event) => {
        const released = event.target.position?.lineNumber;
        if (pressed.current !== null && released !== undefined) {
          const selection = sideEditor.getSelection();
          pressed.current = { ...pressed.current, line: released, selection };
        }
        const from = removedFrom.current;
        removedFrom.current = null;
        const line = from === null ? null : removedLineAt(created, event);
        if (from === null || line === null) return;
        stepped.current = true;
        choose(created, {
          side: "original",
          start: Math.min(from, line),
          end: Math.max(from, line),
        });
      });
      sideEditor.onDidChangeCursorPosition(() => {
        if (!stepping.current) moved.current();
      });
      sideEditor.onDidChangeCursorSelection((event) => {
        if (event.source !== "keyboard") return;
        pressed.current = null;
        pointed.current = true;
        focusedSide.current = side;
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
    if (flow !== undefined) {
      joined.current = joinFlow(
        flow,
        element,
        [sides.original, sides.modified],
        sides.modified,
        () => created.getLineChanges() !== null,
      );
    }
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
      joined.current?.measure();
      setTimeout(() => {
        const pending = pendingRun.current;
        if (pending === null || diffEditor.current !== created) return;
        if (created.getLineChanges() === null) return;
        pendingRun.current = null;
        pending();
      });
    });

    const stopTheme = onThemeChange(applyMonacoTheme);

    return () => {
      stopTheme();
      joined.current?.stop();
      joined.current = null;
      const model = created.getModel();
      shownModel.current?.dispose();
      shownModel.current = null;
      created.dispose();
      model?.original.dispose();
      model?.modified.dispose();
      diffEditor.current = null;
      notes.current = null;
      shownPath.current = null;
    };
  }, [choose, flow]);

  useEffect(() => {
    const created = diffEditor.current;
    if (created === null) return;
    shownInline.current = inline;
    const lay = () => {
      created.updateOptions({ renderSideBySide: !inline });
    };
    if (joined.current === null) keepTopLine(created.getModifiedEditor(), lay);
    else joined.current.keepLine(lay);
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
      pendingRun.current = null;
    }
    const language = diffLanguage(path);
    const shown = {
      original: plainModel(original, language),
      modified: plainModel(modified, language),
    };
    revealed.current = { original: shown.original.revealed, modified: shown.modified.revealed };
    const previousModel = shownModel.current;
    shownModel.current = created.createViewModel({
      original: shown.original.model,
      modified: shown.modified.model,
    });
    created.setModel(shownModel.current);
    previousModel?.dispose();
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
