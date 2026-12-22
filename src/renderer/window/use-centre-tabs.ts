import { useCallback, useState } from "react";
import type {
  ChangesView as ChangesShown,
  InterfaceState,
  WorkspaceRef,
} from "../../shared/bridge-contract.ts";
import { workspacePlace } from "../changes/use-changes.ts";
import { useOpenDiffs } from "../changes/use-open-diffs.ts";
import type { InstalledView } from "../extensions/use-installed-views.ts";
import { useFileTabs } from "../files/use-file-tabs.ts";
import type { CentreFiles } from "../sessions/session-tabs.tsx";
import type { Sessions } from "../sessions/use-sessions.ts";
import type { UpdateInterface } from "./interface-state.ts";

interface CentreTabsInput {
  here: WorkspaceRef | null;
  gitHere: WorkspaceRef | null;
  sessionHere: WorkspaceRef | undefined;
  sessions: Pick<Sessions, "activeOf" | "tabsOf">;
  state: InterfaceState;
  update: UpdateInterface;
  isListed: (place: string) => boolean;
  listedWorkspace: (ref: WorkspaceRef) => boolean;
  views: readonly InstalledView[];
  viewsOpenable: boolean;
  leave: () => void;
}
interface CentreTabs extends Pick<ReturnType<typeof useOpenDiffs>, "diff" | "opened"> {
  seeDiff: ReturnType<typeof useOpenDiffs>["see"];
  followDiff: ReturnType<typeof useOpenDiffs>["follow"];
  diffFront: boolean;
  fileTabs: ReturnType<typeof useFileTabs>;
  fileFront: boolean;
  viewFront: InstalledView | undefined;
  openFile: (path: string) => void;
  openDiff: (view: ChangesShown, path: string) => void;
  openView: (key: string) => void;
  showSessions: () => void;
  strip: CentreFiles;
}

export function useCentreTabs({
  here,
  gitHere,
  sessionHere,
  sessions,
  state,
  update,
  isListed,
  listedWorkspace,
  views,
  viewsOpenable,
  leave,
}: CentreTabsInput): CentreTabs {
  const hereText = here === null ? null : workspacePlace(here);
  const [front, setFront] = useState<{ place: string; tab: "file" | "diff" | "view" } | null>(null);
  const [openViews, setOpenViews] = useState<
    ReadonlyMap<string, { keys: readonly string[]; active: string }>
  >(new Map());
  const {
    diff,
    opened,
    open: openDiffTab,
    close: closeDiff,
    see: seeDiff,
    follow: followDiff,
  } = useOpenDiffs(gitHere, isListed);
  const fileTabs = useFileTabs(state, update, here, listedWorkspace);
  const openFileTab = fileTabs.open;
  const activateFileTab = fileTabs.activate;
  const frontHere = hereText !== null && front?.place === hereText ? front.tab : null;
  const diffFront = frontHere === "diff" && diff !== null;
  const fileFront = frontHere === "file" && fileTabs.active !== null;
  const sessionMark = {
    place: hereText,
    active: sessionHere === undefined ? undefined : sessions.activeOf(sessionHere),
    count: sessionHere === undefined ? 0 : sessions.tabsOf(sessionHere).length,
  };
  const [seenMark, setSeenMark] = useState(sessionMark);
  const closedOne = seenMark.place === hereText && sessionMark.count < seenMark.count;
  if (
    seenMark.place !== hereText ||
    seenMark.active !== sessionMark.active ||
    seenMark.count !== sessionMark.count
  ) {
    setSeenMark(sessionMark);
    if (!closedOne) setFront(null);
  }
  const openFile = useCallback(
    (path: string) => {
      leave();
      openFileTab(path);
      setFront(hereText === null ? null : { place: hereText, tab: "file" });
    },
    [openFileTab, hereText, leave],
  );
  const openDiff = useCallback(
    (view: ChangesShown, path: string) => {
      leave();
      openDiffTab(view, path);
      setFront(hereText === null ? null : { place: hereText, tab: "diff" });
    },
    [openDiffTab, hereText, leave],
  );
  const showSessions = useCallback(() => {
    setFront(null);
  }, []);
  const viewsHere = hereText === null ? undefined : openViews.get(hereText);
  const openHere = (viewsHere?.keys ?? []).flatMap((key) =>
    views.filter((view) => view.key === key),
  );
  const activeView = openHere.find((view) => view.key === viewsHere?.active) ?? openHere.at(-1);
  const viewFront = frontHere === "view" ? activeView : undefined;
  const openView = useCallback(
    (key: string) => {
      if (hereText === null) return;
      leave();
      setOpenViews((current) => {
        const keys = current.get(hereText)?.keys ?? [];
        return new Map(current).set(hereText, {
          keys: keys.includes(key) ? keys : [...keys, key],
          active: key,
        });
      });
      setFront({ place: hereText, tab: "view" });
    },
    [hereText, leave],
  );
  const closeView = useCallback(
    (key: string) => {
      if (hereText === null) return;
      setOpenViews((current) => {
        const shown = current.get(hereText);
        if (shown === undefined) return current;
        const keys = shown.keys.filter((each) => each !== key);
        const next = new Map(current);
        if (keys.length === 0) next.delete(hereText);
        else
          next.set(hereText, {
            keys,
            active: shown.active === key ? (keys.at(-1) ?? "") : shown.active,
          });
        return next;
      });
      if (activeView?.key === key && frontHere === "view") setFront(null);
    },
    [hereText, activeView, frontHere],
  );
  const strip: CentreFiles = {
    paths: fileTabs.paths,
    active: fileTabs.active,
    front: fileFront,
    onActivate: (index) => {
      activateFileTab(index);
      setFront(hereText === null ? null : { place: hereText, tab: "file" });
    },
    onClose: fileTabs.close,
    diff:
      diff === null
        ? null
        : {
            path: diff.path,
            front: diffFront,
            onActivate: () => {
              setFront(hereText === null ? null : { place: hereText, tab: "diff" });
            },
            onClose: closeDiff,
          },
    views: {
      open: openHere,
      offered: viewsOpenable ? views : [],
      front: viewFront?.key ?? null,
      onOpen: openView,
      onActivate: (key) => {
        if (hereText === null) return;
        setOpenViews((current) => {
          const shown = current.get(hereText);
          return shown === undefined
            ? current
            : new Map(current).set(hereText, { ...shown, active: key });
        });
        setFront({ place: hereText, tab: "view" });
      },
      onClose: closeView,
    },
  };
  return {
    diff,
    opened,
    seeDiff,
    followDiff,
    diffFront,
    fileTabs,
    fileFront,
    viewFront,
    openFile,
    openDiff,
    openView,
    showSessions,
    strip,
  };
}
