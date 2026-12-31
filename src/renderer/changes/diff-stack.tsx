import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  changesLimits,
  type ChangedFile,
  type ChangesView,
  type WorkspaceRef,
} from "../../shared/bridge-contract.ts";
import { byFolder } from "../../shared/folder-order.ts";
import { visibleText } from "../../shared/visible-text.ts";
import type { EditorFlow } from "../diff/editor-flow.ts";
import type { NoteLines } from "../diff/read-only-editor.tsx";
import { Tooltip } from "../ui/tooltip.tsx";
import { ChangedCounts, ChangedPath } from "./changed-path.tsx";
import { rowName } from "./change-words.ts";
import { FileDiff } from "./file-diff.tsx";
import { LeftOut } from "./left-out.tsx";
import { filesWithin, guessedHeight, placesOf, type Span } from "./stack-places.ts";
import type { ListedChanges } from "./use-changes.ts";
import type { OpenDiff } from "./use-open-diffs.ts";
import type { Review } from "./use-review.ts";

export const noLines: readonly NoteLines[] = [];

interface DiffStackProps {
  diff: OpenDiff;
  files: readonly ChangedFile[];
  listed: ListedChanges;
  front: boolean;
  inline: boolean;
  noted: ReadonlyMap<string, readonly NoteLines[]>;
  review: Review;
  onDrawn: () => void;
}
interface BlockProps {
  workspace: WorkspaceRef;
  view: ChangesView;
  file: ChangedFile;
  height: number;
  inline: boolean;
  onScreen: boolean;
  askable: boolean;
  waiting: string | null;
  onAnswer: ListedChanges["onAnswer"];
  noted: readonly NoteLines[];
  scroller: EditorFlow["scroller"];
  current: Pick<Review, "onHandle" | "onMoved" | "onShown"> | null;
  onSeen: Review["onSeen"];
  onHeight: (path: string, height: number) => void;
  onHold: (path: string) => void;
}
interface Drawn {
  files: readonly ChangedFile[];
  near: Span;
  shown: Span;
}

const headerHeight = 36;
const shownLeast = 10;
const nowhere: Drawn = { files: [], near: { from: 0, to: 0 }, shown: { from: 0, to: 0 } };
const nothing = () => undefined;

function stillThere(
  { from, to }: Span,
  before: readonly ChangedFile[],
  files: readonly ChangedFile[],
): Span {
  const paths = new Set(before.slice(from, to).map(({ path }) => path));
  const first = files.findIndex(({ path }) => paths.has(path));
  return { from: Math.max(first, 0), to: files.findLastIndex(({ path }) => paths.has(path)) + 1 };
}

function sameSpan(one: Span, other: Span): boolean {
  return one.from === other.from && one.to === other.to;
}

const Block = memo(function Block({
  workspace,
  view,
  file,
  height,
  inline,
  onScreen,
  askable,
  waiting,
  onAnswer,
  noted,
  scroller,
  current,
  onSeen,
  onHeight,
  onHold,
}: BlockProps) {
  const body = useRef<HTMLDivElement>(null);
  const { path } = file;
  const flow = useMemo<EditorFlow>(
    () => ({
      scroller,
      body,
      header: headerHeight,
      onHeight: (next) => {
        onHeight(path, next);
      },
      onBring: () => {
        onHold(path);
      },
    }),
    [scroller, path, onHeight, onHold],
  );
  return (
    <section
      aria-label={rowName(file)}
      data-testid="diff-file"
      data-path={path}
      data-current={current === null ? undefined : "true"}
      onFocus={() => {
        onHold(path);
      }}
      onPointerDownCapture={() => {
        onHold(path);
      }}
    >
      <div
        className={`sticky top-0 z-10 flex h-9 items-center gap-3 border-b border-line px-4 ${current === null ? "bg-side" : "bg-sel"}`}
      >
        <Tooltip text={visibleText(path)}>
          <span
            data-testid="diff-file-path"
            dir="ltr"
            className="flex min-w-0 font-mono text-[12px] whitespace-nowrap [unicode-bidi:isolate]"
          >
            <ChangedPath path={path} />
          </span>
        </Tooltip>
        <ChangedCounts file={file} testId="diff-file-counts" />
      </div>
      <div ref={body} style={{ height }}>
        <div className="sticky top-9 h-[min(100%,calc(100cqh-36px))]">
          <FileDiff
            workspace={workspace}
            view={view}
            file={file}
            inline={inline}
            front={onScreen}
            askable={askable}
            onAnswer={onAnswer}
            waiting={waiting}
            noted={noted}
            handle={current?.onHandle}
            onMoved={current?.onMoved ?? nothing}
            onShown={current?.onShown ?? nothing}
            onSeen={onSeen}
            flow={flow}
          />
        </div>
      </div>
    </section>
  );
});

export function DiffStack({
  diff,
  files,
  listed,
  front,
  inline,
  noted,
  review,
  onDrawn,
}: DiffStackProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const [heights, setHeights] = useState<ReadonlyMap<string, number>>(new Map());
  const [drawn, setDrawn] = useState(nowhere);
  const anchor = useRef({ path: diff.path, offset: 0 });
  const held = useRef<string | null>(diff.path);
  const placed = useRef(0);
  const { onFollow, onHandle, onMoved, onShown } = review;
  const { path: currentPath } = diff;
  const tops = useMemo(
    () =>
      placesOf(files.map((file) => headerHeight + (heights.get(file.path) ?? guessedHeight(file)))),
    [files, heights],
  );
  const laid = useRef({ files, heights, tops });
  const current = useMemo(() => ({ onHandle, onMoved, onShown }), [onHandle, onMoved, onShown]);

  const onHeight = useCallback((path: string, height: number) => {
    queueMicrotask(() => {
      flushSync(() => {
        setHeights((last) => {
          if (last.get(path) === height) return last;
          const next = new Map(last);
          next.delete(path);
          next.set(path, height);
          const oldest = next.keys().next().value;
          if (next.size > changesLimits.files && oldest !== undefined) next.delete(oldest);
          return next;
        });
      });
    });
  }, []);

  const look = useCallback(() => {
    const element = scroller.current;
    if (element === null || element.clientHeight === 0) return;
    const { scrollTop: top, clientHeight: tall } = element;
    const near = filesWithin(tops, top - tall / 2, top + tall * 1.5);
    const shown = filesWithin(
      tops,
      top + headerHeight + shownLeast,
      top + tall - headerHeight - shownLeast,
    );
    setDrawn((last) =>
      last.files === files && sameSpan(last.near, near) && sameSpan(last.shown, shown)
        ? last
        : { files, near, shown },
    );
    const holding = files.findIndex(({ path }) => path === held.current);
    const inView = filesWithin(tops, top + headerHeight, top + tall);
    if (holding >= inView.from && holding < inView.to) return;
    held.current = null;
    const next = files[Math.min(inView.from, files.length - 1)];
    if (next !== undefined) onFollow(next.path);
  }, [tops, files, onFollow]);

  const keepPlace = useCallback((element: HTMLElement) => {
    const { scrollTop: top, clientHeight: tall } = element;
    const { files: before, heights: known, tops: starts } = laid.current;
    placed.current = top;
    const { from, to } = filesWithin(starts, top + headerHeight, top + tall);
    const measured = before.findIndex(
      ({ path }, index) => index >= from && index < to && known.has(path),
    );
    const index = measured === -1 ? from : measured;
    const file = before[index];
    if (file !== undefined) {
      anchor.current = { path: file.path, offset: top - (starts[index] ?? 0) };
    }
  }, []);

  const place = useCallback(() => {
    const element = scroller.current;
    if (element === null || element.clientHeight === 0) return;
    const { scrollTop: top, scrollHeight: full, clientHeight: tall } = element;
    const isCutOff = top < placed.current && top >= full - tall - 1;
    if (Math.abs(top - placed.current) >= 1 && !isCutOff) keepPlace(element);
    laid.current = { files, heights, tops };
    const { path, offset } = anchor.current;
    const at = files.findIndex((file) => file.path === path);
    const after = files.findIndex((file) => byFolder(file.path, path) > 0);
    const index = at === -1 ? (after === -1 ? files.length - 1 : after) : at;
    element.scrollTop = (tops[index] ?? 0) + (at === -1 ? 0 : offset);
    placed.current = element.scrollTop;
    element.dispatchEvent(new Event("scroll"));
    look();
  }, [tops, files, heights, look, keepPlace]);

  const onScroll = () => {
    const element = scroller.current;
    if (element === null || element.clientHeight === 0) return;
    if (Math.abs(element.scrollTop - placed.current) < 1) return;
    keepPlace(element);
    look();
  };

  useLayoutEffect(() => {
    if (diff.followed) return;
    held.current = diff.path;
    placed.current = scroller.current?.scrollTop ?? 0;
    anchor.current = { path: diff.path, offset: 0 };
  }, [diff]);
  useLayoutEffect(place, [place, diff]);
  useEffect(() => {
    const element = scroller.current;
    if (element === null) return;
    const observer = new ResizeObserver(place);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [place]);
  useEffect(onDrawn);

  const hold = useCallback(
    (path: string) => {
      held.current = path;
      onFollow(path);
    },
    [onFollow],
  );
  const { near, shown } = useMemo(() => {
    if (drawn.files === files) return drawn;
    return {
      near: stillThere(drawn.near, drawn.files, files),
      shown: stillThere(drawn.shown, drawn.files, files),
    };
  }, [drawn, files]);
  const changes = listed.list?.changes;
  const end = tops.at(-1) ?? 0;
  return (
    <div
      ref={scroller}
      data-testid="diff-stack"
      onScroll={onScroll}
      className="h-full overflow-x-hidden overflow-y-auto [container-type:size] [overflow-anchor:none]"
    >
      <div style={{ height: tops[near.from] ?? 0 }} />
      {files.slice(near.from, near.to).map((file, at) => {
        const index = near.from + at;
        return (
          <Block
            key={file.path}
            workspace={diff.workspace}
            view={diff.view}
            file={file}
            height={(tops[index + 1] ?? 0) - (tops[index] ?? 0) - headerHeight}
            inline={inline}
            onScreen={front && index >= shown.from && index < shown.to}
            askable={front && listed.fresh}
            waiting={listed.fresh ? null : listed.error}
            onAnswer={listed.onAnswer}
            noted={noted.get(file.path) ?? noLines}
            scroller={scroller}
            current={file.path === currentPath ? current : null}
            onSeen={review.onSeen}
            onHeight={onHeight}
            onHold={hold}
          />
        );
      })}
      <div style={{ height: end - (tops[near.to] ?? end) }} />
      {changes?.kind === "files" && (
        <div className="pb-3">
          <LeftOut {...changes} testId="diff-stack" />
        </div>
      )}
    </div>
  );
}
