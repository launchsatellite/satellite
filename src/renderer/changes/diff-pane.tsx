import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ChangedFile, FileSides } from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { KeyHint } from "../ui/key-hint.tsx";
import { Segmented } from "../ui/segmented.tsx";
import { Tooltip } from "../ui/tooltip.tsx";
import { ChangedCounts, ChangedPath } from "./changed-path.tsx";
import { Sentence } from "./changes-sentence.tsx";
import { isWhole, missingSentence, openingSentence, unavailableSentence } from "./change-words.ts";
import { FileDiff, sideOnly } from "./file-diff.tsx";
import { isLost } from "./lost-focus.ts";
import { changesPlace, filesOf, type ListedChanges } from "./use-changes.ts";
import type { OpenDiff } from "./use-open-diffs.ts";
import type { Review } from "./use-review.ts";

interface DiffPaneProps {
  diff: OpenDiff;
  listed: ListedChanges;
  front: boolean;
  inline: boolean;
  onInline: (inline: boolean) => void;
  onNarrow: (narrow: boolean) => void;
  onSeen: (file: ChangedFile, shown: FileSides["kind"]) => void;
  review: Review;
}

const splitMinWidth = 700;
const reviewKeysSentence = "J and K move between files, N and P between changes.";
const layouts = [
  { value: "side-by-side", label: "Side by side", testId: "diff-side-by-side" },
  { value: "inline", label: "Inline", testId: "diff-inline" },
] as const;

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
  onSeen,
  review,
}: DiffPaneProps) {
  const pane = useRef<HTMLDivElement>(null);
  const inside = useRef(false);
  const [narrow, setNarrow] = useState(true);
  const { file, reached, shown } = review;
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
  useEffect(() => {
    if (front && inside.current && isLost()) pane.current?.focus();
  });
  const layoutShown = !narrow && shown !== null && sideOnly(shown.letter) === null;
  return (
    <div
      ref={pane}
      tabIndex={-1}
      data-testid="diff-pane"
      className="flex min-h-0 flex-1 flex-col outline-none"
      onKeyDown={(event) => {
        review.press({ event, view: diff.view, files: filesOf(listed.list), focused: undefined });
      }}
      onFocus={() => {
        inside.current = true;
      }}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (next instanceof Node && !event.currentTarget.contains(next)) inside.current = false;
      }}
    >
      <div
        data-testid="diff-header"
        className="@container flex h-10 flex-none items-center gap-3 border-b border-line pr-2 pl-4"
      >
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
        <span className="flex-1" />
        <span data-testid="changes-keys" className="flex flex-none items-center text-dim">
          <span aria-hidden className="flex items-center gap-[6px] text-[12px]">
            {reached !== null && (
              <span data-testid="changes-reached" className="mr-2 font-pixel text-[11px]">
                {reached}
              </span>
            )}
            <span className="hidden items-center gap-[6px] @min-[600px]:flex">
              <KeyHint keys="j k" /> files <KeyHint keys="n p" /> changes
            </span>
          </span>
          <span className="sr-only">{reviewKeysSentence}</span>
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
      <div className="min-h-0 flex-1">
        {file === undefined ? (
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
            handle={review.onHandle}
            onMoved={review.onMoved}
            onShown={review.onShown}
            onSeen={onSeen}
          />
        )}
      </div>
    </div>
  );
}
