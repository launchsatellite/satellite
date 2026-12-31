import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { stampedSides } from "../../shared/change-stamp.ts";
import { visibleText } from "../../shared/visible-text.ts";
import type { NoteLines } from "../diff/read-only-editor.tsx";
import { Button } from "../ui/button.tsx";
import { KeyHint } from "../ui/key-hint.tsx";
import { Segmented } from "../ui/segmented.tsx";
import { Tooltip } from "../ui/tooltip.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { ChangedCounts, ChangedPath } from "./changed-path.tsx";
import { Sentence } from "./changes-sentence.tsx";
import { isWhole, missingSentence, openingSentence, unavailableSentence } from "./change-words.ts";
import { changeCount, ChangesSummary } from "./changes-summary.tsx";
import { DiffStack, noLines } from "./diff-stack.tsx";
import { FileDiff } from "./file-diff.tsx";
import { isLost } from "./lost-focus.ts";
import { hiddenNameSentence, notablePath, type ReviewNote } from "./review-paste.ts";
import { reviewStep } from "./review-keys.ts";
import { ReviewTray, type NoteDraft, type NotesTarget } from "./review-tray.tsx";
import { changesPlace, filesOf, type ListedChanges } from "./use-changes.ts";
import type { OpenDiff } from "./use-open-diffs.ts";
import { typesText, type Review } from "./use-review.ts";

export interface PaneNotes {
  list: readonly ReviewNote[];
  draft: NoteDraft | null;
  onDraft: (draft: NoteDraft | null) => void;
  words: () => string;
  onWords: (words: string) => void;
  targets: readonly NotesTarget[];
  chosen: NotesTarget | undefined;
  onChoose: (target: NotesTarget) => void;
  onAdd: () => void;
  handed: boolean;
  onBringBack: () => void;
  onDismiss: () => void;
  onRemove: (id: string) => void;
  onKeep: (note: Omit<ReviewNote, "id">) => boolean;
  onOpen: (note: ReviewNote) => void;
  say: (sentence: string) => void;
}

interface DiffPaneProps {
  diff: OpenDiff;
  listed: ListedChanges;
  front: boolean;
  inline: boolean;
  onInline: (inline: boolean) => void;
  onNarrow: (narrow: boolean) => void;
  review: Review;
  notes?: PaneNotes | undefined;
}

const noNotes: readonly ReviewNote[] = [];
const splitMinWidth = 700;
const noLinesSentence = "Click a line or select lines in the diff first, then add a note.";
const noDiffNoteSentence = "This file shows no diff to note.";
const reviewKeysSentence = "J and K move between files, N and P between changes.";
const reaches = [
  { value: "one", label: "One file", testId: "diff-one" },
  { value: "all", label: "All files", testId: "diff-all" },
] as const;
const layouts = [
  { value: "side-by-side", label: "Side by side", testId: "diff-side-by-side" },
  { value: "inline", label: "Inline", testId: "diff-inline" },
] as const;

function fileCount(listed: ListedChanges): string {
  const count = changeCount(listed);
  if (count === undefined) return "All files";
  return count === "1" ? "1 file" : `${count} files`;
}

function absentSentence({ list, error, fresh }: ListedChanges): string {
  if (list === undefined) return error ?? openingSentence;
  if (list.changes.kind === "unavailable") {
    return unavailableSentence(list.changes.reason, list.base);
  }
  return fresh ? missingSentence(isWhole(list)) : (error ?? openingSentence);
}

export function DiffPane({
  diff,
  listed,
  front,
  inline,
  onInline,
  onNarrow,
  review,
  notes,
}: DiffPaneProps) {
  const pane = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const inside = useRef(false);
  const inDiff = useRef(false);
  const [narrow, setNarrow] = useState(true);
  const { all, file, reached, shown, handle } = review;
  const files = filesOf(listed.list);
  const draft = notes?.draft ?? null;
  const [asked, setAsked] = useState(0);
  const reveal = useRef<ReviewNote | null>(null);
  const list = notes?.list ?? noNotes;
  const noted = useMemo(() => {
    const lines = new Map<string, NoteLines[]>();
    for (const { view, file: path, side, start, end } of list) {
      if (view === diff.view) lines.set(path, [...(lines.get(path) ?? []), { side, start, end }]);
    }
    return lines;
  }, [list, diff.view]);
  const text =
    shown?.current === true && shown.view === diff.view && shown.path === diff.path
      ? shown.text
      : null;
  const shownHere = text !== null;
  useEffect(() => {
    const pending = reveal.current;
    if (pending === null) return;
    const open = pending.view === diff.view && pending.file === diff.path;
    if (open && (!shownHere || handle === null)) return;
    reveal.current = null;
    if (!open || handle === null) return;
    handle.reveal(pending);
  }, [shownHere, handle, diff.view, diff.path]);
  const startNote = () => {
    if (notes === undefined) return;
    const lines = shownHere && file !== undefined ? (handle?.lines() ?? null) : null;
    if (file === undefined || shown === null || text === null) {
      notes.say(noDiffNoteSentence);
      return;
    }
    if (lines === null) {
      notes.say(noLinesSentence);
      return;
    }
    const path = lines.side === "original" ? (file.from ?? file.path) : file.path;
    if (!notablePath(path)) {
      notes.say(hiddenNameSentence);
      return;
    }
    const version = stampedSides(shown.stamp)[lines.side];
    setAsked((count) => count + 1);
    notes.onDraft({
      ...lines,
      path,
      view: diff.view,
      base: listed.list?.base ?? null,
      file: diff.path,
      seen: { version, text: text[lines.side] },
      checked: version,
      changed: false,
    });
  };
  const keepNote = (text: string) => {
    if (draft === null || notes === undefined) return;
    const kept = notes.onKeep({ ...draft, text });
    if (kept) notes.onDraft(null);
  };
  useLayoutEffect(() => {
    const element = pane.current;
    if (element === null) return;
    const measure = () => {
      if (element.clientWidth > 0) setNarrow(element.clientWidth < splitMinWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  useEffect(() => {
    onNarrow(narrow);
  }, [narrow, onNarrow]);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && pane.current?.contains(event.target) !== true) {
        inside.current = false;
      }
    };
    window.addEventListener("pointerdown", outside, { capture: true });
    return () => {
      window.removeEventListener("pointerdown", outside, { capture: true });
    };
  }, []);
  const keepFocus = () => {
    if (!front || !inside.current || !isLost()) return;
    if (inDiff.current || handle === null) pane.current?.focus();
    else handle.focus();
  };
  useEffect(keepFocus);
  useEffect(() => {
    if (!all || diff.followed || !shownHere || handle === null) return;
    const active = document.activeElement;
    if (active === pane.current || body.current?.contains(active) === true) handle.focus();
  }, [all, diff, shownHere, handle]);
  const layoutShown = !narrow && review.isTwoSided;
  return (
    <div
      ref={pane}
      tabIndex={-1}
      data-testid="diff-pane"
      className="flex min-h-0 flex-1 flex-col outline-none"
      onKeyDown={(event) => {
        const noting = reviewStep(event.nativeEvent)?.unit === "note";
        if (noting && notes !== undefined && !typesText(event.target)) {
          event.preventDefault();
          startNote();
          return;
        }
        review.press({ event, view: diff.view, files, focused: undefined });
      }}
      onFocus={(event) => {
        inside.current = true;
        inDiff.current = body.current?.contains(event.target) === true;
      }}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (next instanceof Node && !event.currentTarget.contains(next)) inside.current = false;
      }}
    >
      <div
        data-testid="diff-header"
        className="@container flex h-10 phone:h-14 flex-none items-center gap-3 border-b border-line pr-2 pl-4"
      >
        {all ? (
          <span
            data-testid="diff-files"
            className="flex flex-none items-center gap-3 text-[12px] text-fg2"
          >
            <span>{fileCount(listed)}</span>
            <ChangesSummary listed={listed} />
          </span>
        ) : (
          <>
            <Tooltip text={visibleText(diff.path)}>
              <span
                data-testid="diff-path"
                dir="ltr"
                className="flex min-w-0 font-mono text-[12px] whitespace-nowrap [unicode-bidi:isolate]"
              >
                <ChangedPath path={diff.path} />
              </span>
            </Tooltip>
            {file !== undefined && <ChangedCounts file={file} testId="diff-counts" />}
          </>
        )}
        {diff.view === "branch" && listed.list?.base != null && (
          <Tooltip text={`From ${visibleText(listed.list.base)}`}>
            <span
              data-testid="diff-base"
              className="min-w-0 shrink-[4] truncate text-[12px] text-dim"
            >
              From <VisibleName text={listed.list.base} />
            </span>
          </Tooltip>
        )}
        <span className="flex-1" />
        <span data-testid="changes-keys" className="flex flex-none items-center text-dim">
          <span aria-hidden className="flex items-center gap-[6px] text-[12px]">
            {reached !== null && (
              <span data-testid="changes-reached" className="mr-2 font-pixel text-[11px]">
                {reached}
              </span>
            )}
            <span className="hidden items-center gap-[6px] @min-[760px]:flex">
              <KeyHint keys="j k" /> Files <KeyHint keys="n p" /> Changes
            </span>
          </span>
          <span className="sr-only">{reviewKeysSentence}</span>
        </span>
        {notes !== undefined && (
          <Button
            variant="ghost"
            size="small"
            testId="note-add"
            shortcut="c"
            tooltip="Add a note on the selected lines"
            onClick={startNote}
          >
            Add note
          </Button>
        )}
        <span className="flex flex-none">
          <Segmented
            label="Files to show"
            value={all ? "all" : "one"}
            options={reaches}
            onChange={(reach) => {
              review.onAll(reach === "all");
            }}
          />
        </span>
        {layoutShown && (
          <span className="flex flex-none">
            <Segmented
              label="Diff layout"
              value={inline ? "inline" : "side-by-side"}
              options={layouts}
              onChange={(layout) => {
                onInline(layout === "inline");
              }}
            />
          </span>
        )}
      </div>
      <div ref={body} className="min-h-0 flex-1">
        {all && files.length > 0 ? (
          <DiffStack
            key={changesPlace(diff.workspace, diff.view)}
            diff={diff}
            files={files}
            listed={listed}
            front={front}
            inline={inline || narrow}
            noted={noted}
            review={review}
            onDrawn={keepFocus}
          />
        ) : file === undefined ? (
          <Sentence testId="diff-absent" text={absentSentence(listed)} />
        ) : (
          <FileDiff
            key={changesPlace(diff.workspace, diff.view)}
            workspace={diff.workspace}
            view={diff.view}
            file={file}
            inline={inline || narrow}
            front={front}
            askable={front && listed.fresh}
            onAnswer={listed.onAnswer}
            waiting={listed.fresh ? null : listed.error}
            noted={noted.get(file.path) ?? noLines}
            handle={review.onHandle}
            onMoved={review.onMoved}
            onShown={review.onShown}
            onSeen={review.onSeen}
          />
        )}
      </div>
      {notes !== undefined && (
        <ReviewTray
          notes={notes.list}
          draft={draft}
          asked={asked}
          words={notes.words}
          onWords={notes.onWords}
          targets={notes.targets}
          chosen={notes.chosen}
          onSave={keepNote}
          onCancel={() => {
            notes.onDraft(null);
          }}
          handed={notes.handed}
          onBringBack={notes.onBringBack}
          onDismiss={notes.onDismiss}
          onRemove={notes.onRemove}
          onPick={(note) => {
            const isListed = files.some(({ path }) => path === note.file);
            if (all && note.view === diff.view && !isListed) {
              notes.say(absentSentence(listed));
              return;
            }
            if (note.view === diff.view && note.file === diff.path && shownHere) {
              handle?.reveal(note);
              return;
            }
            reveal.current = note;
            notes.onOpen(note);
          }}
          onChoose={notes.onChoose}
          onAdd={notes.onAdd}
        />
      )}
    </div>
  );
}
