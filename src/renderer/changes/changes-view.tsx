import { useEffect, useRef, type KeyboardEvent } from "react";
import type { ChangesView as View, WorkspaceRef } from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { railPanelId, railTabId } from "../rail/rail.tsx";
import { Segmented } from "../ui/segmented.tsx";
import { Tooltip } from "../ui/tooltip.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { ChangeList } from "./change-list.tsx";
import { Sentence } from "./changes-sentence.tsx";
import { ConflictBanner } from "./conflict-banner.tsx";
import { emptySentence, isWhole, unavailableSentence } from "./change-words.ts";
import { isLost } from "./lost-focus.ts";
import { isUnopened, type OpenedFiles } from "./opened-files.ts";
import { changesPlace, filesOf, type ListedChanges } from "./use-changes.ts";
import type { OpenDiff } from "./use-open-diffs.ts";
import type { Review } from "./use-review.ts";

interface ChangesViewProps {
  workspace: WorkspaceRef;
  view: View;
  onView: (view: View) => void;
  listed: ListedChanges;
  diff: OpenDiff | null;
  opened: OpenedFiles;
  onOpen: (view: View, path: string) => void;
  review: Review;
}

const views = [
  { value: "branch", label: "Branch", testId: "changes-view-branch" },
  { value: "uncommitted", label: "Uncommitted", testId: "changes-view-uncommitted" },
] as const;

export function ChangesView({
  workspace,
  view,
  onView,
  listed,
  diff,
  opened,
  onOpen,
  review,
}: ChangesViewProps) {
  const { list, error } = listed;
  const place = changesPlace(workspace, view);
  const inside = useRef(false);
  const panel = useRef<HTMLDivElement>(null);
  const changes = list?.changes;
  const files = filesOf(list);
  const selected = diff?.view === view ? diff.path : undefined;
  const press = (event: KeyboardEvent<HTMLDivElement>) => {
    const row = event.target instanceof HTMLElement ? event.target.dataset["path"] : undefined;
    const path = review.press({ event, view, files, focused: row });
    if (path === undefined) return;
    panel.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`)?.focus();
  };
  useEffect(() => {
    if (!inside.current || !isLost()) return;
    const row = panel.current?.querySelector<HTMLElement>("[role='option'][tabindex='0']");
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
    if (files.length === 0 && isWhole(list)) {
      return <Sentence testId="changes-empty" text={emptySentence(view, list.base)} />;
    }
    return (
      <div className="flex h-full min-h-0 flex-col" onKeyDown={press}>
        <ChangeList
          files={files}
          more={changes.more}
          longPaths={changes.longPaths}
          untrackedLeftOut={changes.untrackedLeftOut}
          selected={selected}
          unopened={(file) =>
            isUnopened(opened, place, file, review.seenInFront && file.path === selected)
          }
          onOpen={(path) => {
            onOpen(view, path);
          }}
        />
        {error !== null && (
          <p data-testid="changes-error" className="px-3 py-2 text-[12px] text-fg2">
            {error}
          </p>
        )}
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
        {list?.base != null && (
          <div className="flex min-h-6 items-center px-1">
            <Tooltip text={`from ${visibleText(list.base)}`}>
              <span
                data-testid="changes-base"
                dir="ltr"
                className={`min-w-0 flex-1 truncate font-mono text-[11.5px] text-dim [unicode-bidi:isolate] ${view === "branch" ? "" : "invisible"}`}
              >
                from <VisibleName text={list.base} />
              </span>
            </Tooltip>
          </div>
        )}
      </div>
      {list !== undefined && (
        <ConflictBanner base={list.base} conflict={listed.fresh ? list.conflict : null} />
      )}
      <div
        ref={panel}
        role="tabpanel"
        id={railPanelId("changes")}
        aria-labelledby={railTabId("changes")}
        tabIndex={files.length === 0 ? 0 : undefined}
        className="min-h-0 flex-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
      >
        {body()}
      </div>
    </div>
  );
}
