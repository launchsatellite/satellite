import { useMemo } from "react";
import type { ProjectView, WorkspaceRef, WorkspaceView } from "../../../shared/bridge-contract.ts";
import type { MergedWorkspace } from "../../workspaces/archive-merged-dialog.tsx";
import type { CommandSpec } from "./guarded.ts";

interface ProjectCommandsInput {
  projects: readonly ProjectView[] | undefined;
  pinned: ReadonlySet<string>;
  aboutRepo: ProjectView | undefined;
  removable: ProjectView | undefined;
  add: () => Promise<WorkspaceRef | undefined>;
  open: (ref: WorkspaceRef | undefined) => void;
  dismissToast: () => void;
  showSidebar: () => void;
  openAbout: (project: ProjectView) => void;
  removeFromWindow: (project: ProjectView) => void;
  pin: (projectId: string, on: boolean) => void;
  moveProject: (projectId: string, before: string | null, on: boolean) => void;
  showDeck: () => void;
  newWorkspaceIn: string | undefined;
  newWorkspace: (projectId: string) => void;
  archivable: ProjectView | undefined;
  archivableWorkspace: WorkspaceView | undefined;
  askArchive: (project: ProjectView, workspace: WorkspaceView) => void;
  merged: readonly MergedWorkspace[];
  setArchivingMerged: (merged: readonly MergedWorkspace[]) => void;
}

export function useProjectCommands({
  projects,
  pinned,
  aboutRepo,
  removable,
  add,
  open,
  dismissToast,
  showSidebar,
  openAbout,
  removeFromWindow,
  pin,
  moveProject,
  showDeck,
  newWorkspaceIn,
  newWorkspace,
  archivable,
  archivableWorkspace,
  askArchive,
  merged,
  setArchivingMerged,
}: ProjectCommandsInput): readonly CommandSpec[] {
  const aboutPinned = aboutRepo !== undefined && pinned.has(aboutRepo.id);
  const isPinned = removable !== undefined && pinned.has(removable.id);
  const removableGroup = projects?.filter(({ id }) => pinned.has(id) === isPinned) ?? [];
  const removableAt = removableGroup.findIndex(({ id }) => id === removable?.id);
  const above = removableGroup[removableAt - 1]?.id;
  const twoBelow =
    removableAt === -1 || removableGroup[removableAt + 1] === undefined
      ? undefined
      : (removableGroup[removableAt + 2]?.id ?? null);
  return useMemo(
    () => [
      {
        id: "project.add",
        title: "Add a project",
        shortcut: { key: "o" },
        available: true,
        run: async () => {
          dismissToast();
          showSidebar();
          open(await add());
        },
      },
      {
        id: "project.about",
        title: "Project settings",
        available: aboutRepo !== undefined,
        run: () => {
          if (aboutRepo !== undefined) openAbout(aboutRepo);
        },
      },
      {
        id: "project.remove",
        title: "Remove this project",
        available: aboutRepo !== undefined,
        run: () => {
          if (aboutRepo !== undefined) removeFromWindow(aboutRepo);
        },
      },
      {
        id: "project.pin",
        title: aboutPinned ? "Unpin this project" : "Pin this project",
        available: aboutRepo !== undefined,
        run: () => {
          if (aboutRepo !== undefined) pin(aboutRepo.id, !aboutPinned);
        },
      },
      {
        id: "project.up",
        title: "Move this project up",
        available: above !== undefined,
        run: () => {
          if (removable !== undefined && above !== undefined) {
            moveProject(removable.id, above, isPinned);
          }
        },
      },
      {
        id: "project.down",
        title: "Move this project down",
        available: twoBelow !== undefined,
        run: () => {
          if (removable !== undefined && twoBelow !== undefined) {
            moveProject(removable.id, twoBelow, isPinned);
          }
        },
      },
      {
        id: "deck.show",
        title: "Go to the Deck",
        shortcut: { key: "0" },
        available: true,
        run: showDeck,
      },
      {
        id: "workspace.new",
        title: "New workspace",
        shortcut: { key: "n" },
        available: newWorkspaceIn !== undefined,
        run: () => {
          if (newWorkspaceIn !== undefined) newWorkspace(newWorkspaceIn);
        },
      },
      {
        id: "workspace.archive",
        title: "Archive this workspace",
        available: archivable !== undefined,
        run: () => {
          if (archivable === undefined || archivableWorkspace === undefined) return;
          askArchive(archivable, archivableWorkspace);
        },
      },
      {
        id: "workspace.archive-merged",
        title: "Archive merged workspaces",
        available: merged.length > 0,
        run: () => {
          setArchivingMerged(merged);
        },
      },
    ],
    [
      add,
      open,
      dismissToast,
      showSidebar,
      aboutRepo,
      openAbout,
      removeFromWindow,
      aboutPinned,
      pin,
      removable,
      above,
      twoBelow,
      moveProject,
      isPinned,
      showDeck,
      newWorkspaceIn,
      newWorkspace,
      archivable,
      archivableWorkspace,
      askArchive,
      merged,
      setArchivingMerged,
    ],
  );
}
