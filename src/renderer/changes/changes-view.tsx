import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import type {
  ChangesList,
  ChangesView as View,
  WorkspaceRef,
} from "../../shared/bridge-contract.ts";
import type { DiffHandle } from "../diff/read-only-editor.tsx";
import { CommandButton } from "../commands/commands-context.tsx";
import { visibleText } from "../../shared/visible-text.ts";
import { KeyHint } from "../ui/key-hint.tsx";
import { Segmented } from "../ui/segmented.tsx";
import { Tooltip } from "../ui/tooltip.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { railPanelId, railTabId } from "../rail/rail.tsx";
import { ChangeList } from "./change-list.tsx";
import { ConflictBanner } from "./conflict-banner.tsx";
import { emptySentence, rowName, unavailableSentence } from "./change-words.ts";
import { FileDiff, sideOnly, type ShownText } from "./file-diff.tsx";
import { reviewStep } from "./review-keys.ts";
import { changesPlace } from "./use-changes.ts";

interface ChangesViewProps {
  workspace: WorkspaceRef;
  view: View;
  onView: (view: View) => void;
  inline: boolean;
  onInline: (inline: boolean) => void;
  list: ChangesList | undefined;
  error: string | null;
  diffHandle: RefObject<DiffHandle | null>;
  onShown: (shown: ShownText | null) => void;
  onNarrow: (narrow: boolean) => void;
  picked: Picked | null;
  onPick: (picked: Picked) => void;
}

export interface Picked {
  place: string;
  path: string;
  index: number;
}

const views = [
  { value: "branch", label: "Branch", testId: "changes-view-branch" },
  { value: "uncommitted", label: "Uncommitted", testId: "changes-view-uncommitted" },
] as const;
const layouts = [
  { value: "side-by-side", label: "Side by side", testId: "diff-side-by-side" },
  { value: "inline", label: "Inline", testId: "diff-inline" },
] as const;

function Sentence({ testId, text }: { testId: string; text: string }) {
  return (
    <div className="flex h-full items-center justify-center p-8">
      <p data-testid={testId} className="max-w-[360px] text-center text-[13px] text-fg2">
        {text}
      </p>
    </div>
  );
}

const splitMinWidth = 700;
const noDiffSentence = "No diff of this file is on screen to move through.";
const reviewKeysSentence = "J and K move between files, N and P between changes.";

function typesText(target: EventTarget): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest(".find-widget") !== null || target.isContentEditable) return true;
  return (
    (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
    !target.readOnly
  );
}

function isLost(): boolean {
  const focused = document.activeElement;
  return focused === null || focused === document.body || !focused.isConnected;
}

export function ChangesView({
  workspace,
  view,
  onView,
  inline,
  onInline,
  list,
  error,
  diffHandle,
  onShown,
  onNarrow,
  picked,
  onPick: setPicked,
}: ChangesViewProps) {
  const place = changesPlace(workspace, view);
  const [layoutShown, setLayoutShown] = useState(false);
  const [pane, setPane] = useState<HTMLDivElement | null>(null);
  const [narrow, setNarrow] = useState(true);
  const inside = useRef(false);
  const panel = useRef<HTMLDivElement>(null);
  const listHost = useRef<HTMLDivElement>(null);
  const [said, setSaid] = useState({ text: "", count: 0 });
  const say = (text: string) => {
    setSaid((last) => ({ text, count: last.count + 1 }));
  };
  const shownDiff = useRef<ShownText | null>(null);
  const [reached, setReached] = useState<{
    path: string;
    stamp: string;
    place: string;
    at: string;
  } | null>(null);
  const show = useCallback(
    (shown: ShownText | null) => {
      shownDiff.current = shown;
      setLayoutShown(shown !== null && sideOnly(shown.letter) === null);
      onShown(shown);
    },
    [onShown],
  );
  useLayoutEffect(() => {
    if (pane === null) return;
    const measure = () => {
      setNarrow(pane.clientWidth < splitMinWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    return () => {
      observer.disconnect();
    };
  }, [pane]);
  useEffect(() => {
    onNarrow(narrow);
  }, [narrow, onNarrow]);
  const changes = list?.changes;
  const files = changes?.kind === "files" ? changes.files : [];
  const kept = picked?.place === place ? picked : null;
  const found = kept === null ? -1 : files.findIndex((file) => file.path === kept.path);
  const index = found !== -1 ? found : Math.min(kept?.index ?? 0, files.length - 1);
  const file = files[index];
  if (file !== undefined && (kept?.path !== file.path || kept.index !== index)) {
    setPicked({ place, path: file.path, index });
  }
  const select = (path: string) => {
    setPicked({ place, path, index: files.findIndex((listed) => listed.path === path) });
    setReached(null);
  };
  const selectedPath = file?.path;
  const review = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = reviewStep({
      key: event.key,
      code: event.code,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      altKey: event.altKey,
      shiftKey: event.shiftKey,
      isComposing: event.nativeEvent.isComposing,
    });
    if (step === undefined || typesText(event.target) || file === undefined) return;
    event.preventDefault();
    if (step.unit === "change") {
      const moved =
        shownDiff.current?.current === true && shownDiff.current.path === file.path
          ? (diffHandle.current?.step(step.direction) ?? null)
          : null;
      setReached(
        moved === null
          ? null
          : {
              path: file.path,
              stamp: file.stamp,
              place,
              at: `${String(moved.index + 1)}/${String(moved.count)}`,
            },
      );
      say(
        moved === null
          ? noDiffSentence
          : `Change ${String(moved.index + 1)} of ${String(moved.count)}`,
      );
      return;
    }
    const target = Math.max(0, Math.min(index + step.direction, files.length - 1));
    const next = files[target] ?? file;
    const row = listHost.current?.querySelector<HTMLElement>(
      `[data-path="${CSS.escape(next.path)}"]`,
    );
    const inList =
      event.target instanceof Node && listHost.current?.contains(event.target) === true;
    if (next !== file) select(next.path);
    const position = `${rowName(next)}, file ${String(target + 1)} of ${String(files.length)}`;
    if (inList) {
      row?.focus();
      if (next === file) say(position);
      return;
    }
    row?.scrollIntoView({ block: "nearest" });
    say(position);
  };
  useEffect(() => {
    if (!inside.current || !isLost()) return;
    const row = listHost.current?.querySelector<HTMLElement>("[aria-selected='true']");
    (row ?? panel.current)?.focus();
  });

  const body = () => {
    if (list === undefined || changes === undefined) {
      return error === null ? null : <Sentence testId="changes-error" text={error} />;
    }
    if (changes.kind === "unavailable") {
      return (
        <Sentence
          testId="changes-unavailable"
          text={unavailableSentence(changes.reason, list.base)}
        />
      );
    }
    if (
      files.length === 0 &&
      changes.more === 0 &&
      changes.longPaths === 0 &&
      !changes.untrackedLeftOut
    ) {
      return <Sentence testId="changes-empty" text={emptySentence(view, list.base)} />;
    }
    return (
      <div className="@container flex h-full min-h-0" onKeyDown={review}>
        <div className="flex h-full min-h-0 w-full flex-col @min-[640px]:flex-row">
          <div
            ref={listHost}
            className="flex max-h-[40%] min-h-0 flex-none flex-col border-b border-line @min-[640px]:max-h-none @min-[640px]:w-[260px] @min-[640px]:border-r @min-[640px]:border-b-0"
          >
            <ChangeList
              files={files}
              more={changes.more}
              longPaths={changes.longPaths}
              untrackedLeftOut={changes.untrackedLeftOut}
              selected={selectedPath}
              onSelect={select}
            />
            {error !== null && (
              <p data-testid="changes-error" className="px-3 py-2 text-[12px] text-fg2">
                {error}
              </p>
            )}
          </div>
          <div
            ref={setPane}
            className="min-h-0 min-w-0 flex-1"
            onPointerDown={() => {
              setReached(null);
            }}
          >
            {file !== undefined && (
              <FileDiff
                workspace={workspace}
                view={view}
                file={file}
                base={list.base}
                inline={inline || narrow}
                handle={diffHandle}
                onShown={show}
              />
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      data-testid="changes"
      className="flex min-h-0 flex-1 flex-col"
      onFocus={() => {
        inside.current = true;
      }}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) inside.current = false;
      }}
    >
      <div className="flex flex-none flex-col gap-[6px] border-b border-line px-2 pb-2">
        <Segmented label="Changes to show" value={view} options={views} onChange={onView} wide />
        {(list?.base != null || (layoutShown && !narrow)) && (
          <div className="flex min-h-6 items-center gap-2 px-1">
            {list?.base != null && (
              <Tooltip text={`from ${visibleText(list.base)}`}>
                <span
                  data-testid="changes-base"
                  dir="ltr"
                  className={`min-w-0 flex-1 truncate font-mono text-[11.5px] text-dim [unicode-bidi:isolate] ${view === "branch" ? "" : "invisible"}`}
                >
                  from <VisibleName text={list.base} />
                </span>
              </Tooltip>
            )}
            {layoutShown && !narrow && (
              <span className="ml-auto flex">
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
        )}
      </div>
      {list !== undefined && <ConflictBanner base={list.base} conflict={list.conflict} />}
      <div
        ref={panel}
        role="tabpanel"
        id={railPanelId("changes")}
        aria-labelledby={railTabId("changes")}
        tabIndex={selectedPath === undefined ? 0 : undefined}
        className="min-h-0 flex-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
      >
        {body()}
      </div>
      <div className="flex flex-none items-center gap-3 border-t border-line p-2">
        <CommandButton
          command="changes.send-lines"
          variant="secondary"
          size="small"
          testId="diff-send-lines"
        >
          Send lines
        </CommandButton>
        {selectedPath !== undefined && (
          <p
            data-testid="changes-keys"
            className="ml-auto flex min-w-0 items-center gap-[6px] truncate text-[12px] text-dim"
          >
            <span aria-hidden className="flex items-center gap-[6px]">
              <KeyHint keys="j k" /> files <KeyHint keys="n p" /> changes
              {reached?.path === selectedPath &&
                reached.stamp === file?.stamp &&
                reached.place === place && (
                  <span data-testid="changes-reached" className="font-pixel text-[11px] text-dim">
                    {reached.at}
                  </span>
                )}
            </span>
            <span className="sr-only">{reviewKeysSentence}</span>
          </p>
        )}
        <span role="status" data-testid="changes-moved" className="sr-only">
          <span key={said.count}>{said.text}</span>
        </span>
      </div>
    </div>
  );
}
