import { type Dispatch, type SetStateAction, useMemo } from "react";
import type { ChangesView, WorkspaceRef } from "../../../shared/bridge-contract.ts";
import type { PaletteMode } from "../../palette/palette.tsx";
import type { PanelId } from "../../rail/rail-panels.ts";
import type { CommandSpec } from "./guarded.ts";

interface WorkCommandsInput {
  changesHere: WorkspaceRef | null;
  shownHere: boolean;
  changesListed: boolean;
  readyListed: boolean;
  runningListed: boolean;
  showPanel: (id: PanelId, ref: WorkspaceRef | null, focus?: boolean) => void;
  shownPullRequestUrl: string | null;
  askPullRequestLink: (address: string) => void;
  changesShown: boolean;
  changesView: ChangesView;
  setChangesView: (view: ChangesView) => void;
  layoutShown: boolean;
  diffInline: boolean;
  setDiffInline: (inline: boolean) => void;
  setPalette: Dispatch<SetStateAction<PaletteMode | null>>;
}

export function useWorkCommands({
  changesHere,
  shownHere,
  changesListed,
  readyListed,
  runningListed,
  showPanel,
  shownPullRequestUrl,
  askPullRequestLink,
  changesShown,
  changesView,
  setChangesView,
  layoutShown,
  diffInline,
  setDiffInline,
  setPalette,
}: WorkCommandsInput): readonly CommandSpec[] {
  return useMemo(
    () => [
      {
        id: "files.show",
        title: "Show the files",
        available: shownHere,
        run: () => {
          showPanel("files", changesHere, true);
        },
      },
      {
        id: "changes.show",
        title: "Show the changes",
        available: changesListed,
        run: () => {
          showPanel("changes", changesHere, true);
        },
      },
      {
        id: "pull-request.show",
        title: "Show what blocks the merge",
        available: readyListed,
        run: () => {
          showPanel("ready", changesHere, true);
        },
      },
      {
        id: "processes.show",
        title: "Show running processes",
        available: runningListed,
        run: () => {
          showPanel("running", changesHere, true);
        },
      },
      {
        id: "pull-request.open",
        title: "Open the pull request on GitHub",
        available: shownHere && shownPullRequestUrl !== null,
        run: () => {
          if (shownPullRequestUrl !== null) askPullRequestLink(shownPullRequestUrl);
        },
      },
      {
        id: "files.open",
        title: "Open a file by name",
        shortcut: { key: "f" },
        available: shownHere,
        run: () => {
          setPalette((open) => (open === "files" ? null : "files"));
        },
      },
      {
        id: "changes.branch",
        title: "Show the branch's changes",
        available: changesShown && changesView === "uncommitted",
        run: () => {
          setChangesView("branch");
        },
      },
      {
        id: "changes.uncommitted",
        title: "Show uncommitted changes",
        available: changesShown && changesView === "branch",
        run: () => {
          setChangesView("uncommitted");
        },
      },
      {
        id: "changes.inline",
        title: "Show the diff inline",
        available: layoutShown && !diffInline,
        run: () => {
          setDiffInline(true);
        },
      },
      {
        id: "changes.side-by-side",
        title: "Show the diff side by side",
        available: layoutShown && diffInline,
        run: () => {
          setDiffInline(false);
        },
      },
    ],
    [
      changesHere,
      shownHere,
      changesListed,
      readyListed,
      runningListed,
      showPanel,
      shownPullRequestUrl,
      askPullRequestLink,
      changesShown,
      changesView,
      setChangesView,
      layoutShown,
      diffInline,
      setDiffInline,
      setPalette,
    ],
  );
}
