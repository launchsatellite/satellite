import { editor } from "monaco-editor/editor/editor.api";
import "monaco-editor/features/codicon/register";
import "monaco-editor/features/diffEditor/register";
import "monaco-editor/languages/definitions/register.all";
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { onThemeChange } from "../ui/shown-theme.ts";
import { diffLanguage } from "./diff-language.ts";
import { applyMonacoTheme } from "./monaco-environment.ts";
import {
  CutShort,
  chosenLines,
  lineMarks,
  notedMarks,
  plainModel,
  gitLineCount,
  pointsAtLine,
  revealNoted,
  stepTo,
  type DiffHandle,
  type DiffSide,
  type NoteLines,
} from "./read-only-editor.tsx";
import { drawnColumns, readOnlyOptions } from "./read-only-options.ts";

interface SideViewProps {
  text: string;
  side: DiffSide | null;
  path: string;
  label: string;
  noted?: readonly NoteLines[];
  handle?: Ref<DiffHandle>;
  onMoved?: () => void;
}

const sideLook = {
  original: {
    className: "line-delete",
    marginClassName: "gutter-delete",
    linesDecorationsClassName: "delete-sign codicon codicon-diff-remove",
  },
  modified: {
    className: "line-insert",
    marginClassName: "gutter-insert",
    linesDecorationsClassName: "insert-sign codicon codicon-diff-insert",
  },
};

function gitLines(model: editor.ITextModel): number[] {
  return Array.from({ length: gitLineCount(model) }, (_, index) => index + 1);
}

const noNotes: readonly NoteLines[] = [];

export function SideView({
  text,
  side,
  path,
  label,
  noted = noNotes,
  handle,
  onMoved,
}: SideViewProps) {
  const stepping = useRef(false);
  const moved = useRef(onMoved);
  useEffect(() => {
    moved.current = onMoved;
  }, [onMoved]);
  const host = useRef<HTMLDivElement>(null);
  const created = useRef<editor.IStandaloneCodeEditor>(null);
  const shownPath = useRef<string>(null);
  const stepped = useRef(false);
  const pointed = useRef(false);
  const notes = useRef<editor.IEditorDecorationsCollection>(null);
  const [cutShort, setCutShort] = useState(false);

  useImperativeHandle(
    handle,
    () => ({
      step: (direction) => {
        const made = created.current;
        const model = made?.getModel() ?? null;
        if (made === null || model === null) return null;
        const last = gitLineCount(model);
        stepping.current = true;
        const step = stepTo(
          made,
          last === 0 ? [] : [{ start: 1, end: last }],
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
        const made = created.current;
        if (made === null || side === null) return null;
        return chosenLines(made, side, pointed.current);
      },
      reveal: (lines) => {
        const made = created.current;
        if (made === null || lines.side !== side) return;
        pointed.current = true;
        revealNoted(made, lines);
      },
    }),
    [side],
  );

  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    applyMonacoTheme();
    const made = editor.create(element, { ...readOnlyOptions, lineDecorationsWidth: 20 });
    created.current = made;
    made.onMouseDown(({ target }) => {
      if (!pointsAtLine(made, target)) return;
      stepped.current = true;
      pointed.current = true;
    });
    notes.current = made.createDecorationsCollection();
    made.onDidChangeCursorPosition(() => {
      if (!stepping.current) moved.current?.();
    });
    made.onDidChangeCursorSelection((event) => {
      if (event.source === "keyboard") pointed.current = true;
    });
    const stopTheme = onThemeChange(applyMonacoTheme);
    return () => {
      stopTheme();
      const model = made.getModel();
      made.dispose();
      model?.dispose();
      created.current = null;
      notes.current = null;
      shownPath.current = null;
    };
  }, []);

  useEffect(() => {
    created.current?.updateOptions({ ariaLabel: label });
  }, [label]);

  useEffect(() => {
    const made = created.current;
    if (made === null) return;
    const previous = made.getModel();
    const viewState = shownPath.current === path ? made.saveViewState() : null;
    if (shownPath.current !== path) {
      stepped.current = false;
      pointed.current = false;
    }
    const { model, revealed } = plainModel(text, diffLanguage(path));
    made.setModel(model);
    if (viewState !== null) made.restoreViewState(viewState);
    shownPath.current = path;
    previous?.dispose();
    const lines = gitLines(model);
    const last = lines.length;
    const sideMark =
      side === null || last === 0
        ? []
        : [
            {
              range: { startLineNumber: 1, startColumn: 1, endLineNumber: last, endColumn: 1 },
              options: { isWholeLine: true, ...sideLook[side] },
            },
          ];
    made.createDecorationsCollection([...sideMark, ...lineMarks(model, lines, revealed)]);
    setCutShort(lines.some((line) => model.getLineMaxColumn(line) > drawnColumns));
  }, [text, side, path]);

  useEffect(() => {
    notes.current?.set(side === null ? [] : notedMarks(noted, side));
  }, [noted, side, text, path]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <CutShort shown={cutShort} plain={side === null} />
      <div
        ref={host}
        data-testid={side === null ? "file-text" : "diff"}
        data-side={side ?? undefined}
        className="min-h-0 flex-1"
      />
    </div>
  );
}
