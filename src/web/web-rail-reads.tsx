import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { branchIsCalm, hasChanges } from "../renderer/changes/change-totals.ts";
import { ChangesSummary, changeCount } from "../renderer/changes/changes-summary.tsx";
import { ChangesView } from "../renderer/changes/changes-view.tsx";
import { CommitsPanel, CommitsSummary, commitCount } from "../renderer/changes/commits-panel.tsx";
import { DiffPane } from "../renderer/changes/diff-pane.tsx";
import { filesOf, useChanges, workspacePlace } from "../renderer/changes/use-changes.ts";
import { useOpenDiffs } from "../renderer/changes/use-open-diffs.ts";
import { useReview, useVisit } from "../renderer/changes/use-review.ts";
import { FilesView } from "../renderer/files/files-view.tsx";
import { forgetTrees } from "../renderer/files/tree-memory.ts";
import { useFileSearch } from "../renderer/files/use-file-search.ts";
import { useFileTabs } from "../renderer/files/use-file-tabs.ts";
import { Palette } from "../renderer/palette/palette.tsx";
import { uncommittedWords } from "../renderer/projects/worktree-words.ts";
import { linkSentence } from "../renderer/pull-request/pull-request-words.ts";
import { ReadySummary, ReadyView } from "../renderer/pull-request/ready-view.tsx";
import { foundOf, usePullRequests } from "../renderer/pull-request/use-pull-requests.ts";
import type { PanelView } from "../renderer/rail/panel.tsx";
import { openByDefault, type PanelId } from "../renderer/rail/rail-panels.ts";
import type { RailPanels } from "../renderer/rail/use-rail-panels.ts";
import { LinkDialog } from "../renderer/sessions/link-dialog.tsx";
import { turnEnded, type Sessions } from "../renderer/sessions/use-sessions.ts";
import type { Notify } from "../renderer/ui/toast.tsx";
import {
  defaultInterfaceState,
  type ChangesView as ChangesShown,
  type CloudCopyView,
  type ProjectView,
  type WorkspaceRef,
} from "../shared/bridge-contract.ts";

interface RailReadsInput {
  readonly place:
    | {
        readonly copy: CloudCopyView;
        readonly project: ProjectView;
        readonly workspace: ProjectView["workspaces"][number];
      }
    | undefined;
  readonly here: WorkspaceRef | null;
  readonly isRailShown: boolean;
  readonly panels: RailPanels;
  readonly sessions: Sessions;
  readonly isListed: (place: string) => boolean;
  readonly notify: Notify;
  readonly onCentre: () => void;
}

const findPauseMs = 400;
const nothing = () => undefined;
const noPlaces: readonly WorkspaceRef[] = [];
const noneElsewhere: ReadonlyMap<string, string> = new Map();
const noViews = {
  ...{ open: [], offered: [], front: null },
  ...{ onOpen: nothing, onActivate: nothing, onClose: nothing },
};

function focusOpenedTab(): void {
  requestAnimationFrame(() => {
    document
      .querySelector<HTMLElement>("[data-testid^='file-tab-'][aria-selected='true']")
      ?.focus();
  });
}

function TreeSlot({ host }: { host: HTMLElement }) {
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    slot.current?.append(host);
    return () => {
      host.remove();
    };
  }, [host]);
  return <div ref={slot} />;
}

export function useRailReads({
  place,
  here,
  isRailShown,
  panels,
  sessions,
  isListed,
  notify,
  onCentre,
}: RailReadsInput) {
  const hereText = here === null ? null : workspacePlace(here);
  const isRoom = place?.copy.repository === null;
  const isMain = here?.workspace === "main";
  const git = isRoom ? null : here;
  const isRead = (id: PanelId) => here !== null && isRailShown && panels.isOpen(id);
  const tabs = here === null ? [] : sessions.tabsOf(here);
  const finished = tabs
    .filter(turnEnded)
    .map((tab) => tab.key)
    .sort()
    .join(" ");

  const [front, setFront] = useState<{ place: string; tab: "file" | "diff" } | null>(null);
  const mark = { place: hereText, active: here === null ? undefined : sessions.activeOf(here) };
  const [seenMark, setSeenMark] = useState(mark);
  if (seenMark.place !== mark.place || seenMark.active !== mark.active) {
    setSeenMark(mark);
    setFront(null);
  }
  const frontHere = front !== null && front.place === hereText ? front.tab : undefined;
  const bring = useCallback(
    (tab: "file" | "diff") => {
      onCentre();
      setFront(hereText === null ? null : { place: hereText, tab });
    },
    [hereText, onCentre],
  );

  const branches = useMemo(
    () =>
      new Map(
        place?.project.workspaces.map(({ key, branch }) => [`${place.project.id}/${key}`, branch]),
      ),
    [place],
  );
  const pullRequests = usePullRequests({
    listed: noPlaces,
    branches,
    shown: isRailShown ? git : null,
    detail: isRead("ready"),
    finished,
    finishedElsewhere: noneElsewhere,
  });
  const entry = git === null ? undefined : pullRequests.of(git);

  const { diff, opened, open: openTab, close: closeDiff, see } = useOpenDiffs(git, isListed);
  const isDiffFront = frontHere === "diff" && diff !== null;
  const visit = useVisit(diff, isDiffFront);
  const visitIn = (view: ChangesShown) => (diff?.view === view ? visit : null);
  const readsDiff = (view: ChangesShown) => isDiffFront && diff.view === view;
  const readsBranch = isRailShown || readsDiff("branch");
  const pullRequestBase = foundOf(entry)?.base ?? null;
  const branch = useChanges(
    git,
    "branch",
    readsBranch,
    finished,
    visitIn("branch"),
    pullRequestBase,
  );
  const [picked, setPicked] = useState<{ place: string; view: ChangesShown } | null>(null);
  const branchState = branch.list?.changes;
  const why = branchState?.kind === "unavailable" ? branchState.reason : undefined;
  const hasNoBranchView = why === "no-base" || why === "main-workspace";
  const view: ChangesShown =
    picked !== null && picked.place === hereText
      ? picked.view
      : hasNoBranchView
        ? "uncommitted"
        : "branch";
  const uncommittedRead =
    readsDiff("uncommitted") ||
    (isRailShown && (isRead("files") || view === "uncommitted" || branchIsCalm(branch)));
  const uncommitted = useChanges(
    git,
    "uncommitted",
    uncommittedRead,
    finished,
    visitIn("uncommitted"),
    pullRequestBase,
  );
  const listed = { branch, uncommitted };
  const changes = listed[view];
  const changed = hasChanges(branch, uncommitted);
  const openDiff = useCallback(
    (shown: ChangesShown, path: string) => {
      openTab(shown, path);
      bring("diff");
    },
    [openTab, bring],
  );
  const review = useReview({
    ...{ diff, visit, opened, front: isDiffFront },
    files: diff === null ? [] : filesOf(listed[diff.view].list),
    answeredVisit: diff === null ? null : listed[diff.view].answeredVisit,
    onSee: see,
    onOpen: openDiff,
  });
  const [isInline, setInline] = useState(false);

  const [kept, setKept] = useState(defaultInterfaceState);
  const isRefListed = useCallback((ref: WorkspaceRef) => isListed(workspacePlace(ref)), [isListed]);
  const fileTabs = useFileTabs(kept, setKept, here, isRefListed);
  const { open: openFileTab } = fileTabs;
  const openFile = useCallback(
    (path: string) => {
      openFileTab(path);
      bring("file");
    },
    [openFileTab, bring],
  );
  const isFileFront = frontHere === "file" && fileTabs.active !== null;
  const [treeHost] = useState(() => document.createElement("div"));
  const [paneHost, setPaneHost] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    forgetTrees(isListed);
  }, [isListed]);

  const [finding, setFinding] = useState<string | null>(null);
  const isFinding = finding !== null && finding === hereText;
  const search = useFileSearch(here, isFinding, findPauseMs);
  const find = useCallback(() => {
    onCentre();
    setFinding(hereText);
  }, [onCentre, hereText, setFinding]);
  const [link, setLink] = useState<string | null>(null);

  const answer = entry?.answer ?? null;
  const isReadyListed =
    git !== null &&
    (answer === null ? !isMain : answer.kind !== "absent" || answer.reason !== "target");
  const commits = branch.commits?.list ?? null;
  const hasCommits =
    git !== null &&
    (branch.list === undefined
      ? branch.error !== null
      : commits === null
        ? why !== "no-commits"
        : commits.entries.length > 0);
  const views: (PanelView | false)[] =
    here === null || hereText === null
      ? []
      : [
          isReadyListed && {
            id: "ready",
            summary: <ReadySummary entry={entry} />,
            body: isRead("ready") && (
              <ReadyView
                key={hereText}
                entry={entry}
                workspace={here}
                onLink={(address) => {
                  onCentre();
                  setLink(address);
                }}
              />
            ),
          },
          git !== null &&
            changed !== false && {
              id: "changes",
              count: changeCount(changes),
              summary: <ChangesSummary listed={changes} />,
              body: isRead("changes") && (
                <ChangesView
                  key={hereText}
                  workspace={here}
                  view={view}
                  onView={(next) => {
                    setPicked({ place: hereText, view: next });
                  }}
                  listed={changes}
                  {...{ diff, opened, review }}
                  onOpen={openDiff}
                />
              ),
            },
          hasCommits && {
            id: "commits",
            count: commits === null || commits.recent ? undefined : commitCount(commits),
            summary: <CommitsSummary kept={branch.commits} />,
            body: isRead("commits") && <CommitsPanel kept={branch.commits} />,
          },
          {
            id: "files",
            summary: uncommittedWords(place?.workspace.changed ?? null),
            body: isRead("files") && <TreeSlot host={treeHost} />,
          },
        ];

  const opensWith = isRoom
    ? openByDefault(true, false)
    : !isMain
      ? openByDefault(false, true)
      : changed === undefined
        ? null
        : openByDefault(true, changed);

  const centre = {
    files: {
      ...{ paths: fileTabs.paths, active: fileTabs.active, front: isFileFront, views: noViews },
      onActivate: (index: number) => {
        fileTabs.activate(index);
        bring("file");
      },
      onClose: fileTabs.close,
      diff: diff && {
        ...{ path: diff.path, front: isDiffFront, onClose: closeDiff },
        onActivate: () => {
          bring("diff");
        },
      },
    },
    fileHost: setPaneHost,
    onSessionsFront: () => {
      setFront(null);
    },
    diffPane: diff !== null && (
      <DiffPane
        key={hereText}
        diff={diff}
        listed={listed[diff.view]}
        front={isDiffFront}
        inline={isInline}
        onInline={setInline}
        onNarrow={nothing}
        review={review}
      />
    ),
  };

  const standing = (
    <>
      {here !== null &&
        (isRead("files") || isFileFront) &&
        createPortal(
          <FilesView
            key={hereText}
            workspace={here}
            treeShown={isRead("files")}
            tabs={{ ...fileTabs, open: openFile }}
            list={uncommitted.list}
            finished={finished}
            paneHost={paneHost}
            onShown={nothing}
          />,
          treeHost,
        )}
      {isFinding && (
        <Palette
          mode="files"
          onClose={() => {
            setFinding(null);
          }}
          switcher={[]}
          onOpenWorkspace={nothing}
          files={search.search}
          onOpenFile={(path) => {
            openFile(path);
            focusOpenedTab();
          }}
          onQuery={search.ask}
        />
      )}
      {link !== null && (
        <LinkDialog
          address={link}
          description={linkSentence}
          returnFocusTo={["ready-open", "rail-show"]}
          onClose={() => {
            setLink(null);
          }}
          notify={notify}
        />
      )}
      <span role="status" data-testid="changes-moved" className="sr-only">
        <span key={review.said.count}>{review.said.text}</span>
      </span>
    </>
  );
  const isOverlaid = isFinding || link !== null;
  const closeOverlays = () => {
    setFinding(null);
    setLink(null);
  };
  return { opensWith, views, centre, standing, find, isOverlaid, closeOverlays };
}
