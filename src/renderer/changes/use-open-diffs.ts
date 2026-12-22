import { useCallback, useState } from "react";
import type {
  ChangedFile,
  ChangesView,
  FileSides,
  WorkspaceRef,
} from "../../shared/bridge-contract.ts";
import { markOpened, type OpenedFiles } from "./opened-files.ts";
import { changesPlace, workspacePlace } from "./use-changes.ts";

export interface OpenDiff {
  workspace: WorkspaceRef;
  view: ChangesView;
  path: string;
  followed: boolean;
}
interface OpenDiffs {
  diff: OpenDiff | null;
  opened: OpenedFiles;
  open: (view: ChangesView, path: string) => void;
  follow: (path: string) => void;
  close: () => void;
  see: (file: ChangedFile, shown: FileSides["kind"]) => void;
}

function listedOnly<T>(
  kept: ReadonlyMap<string, T>,
  isListed: (place: string) => boolean,
): Map<string, T> {
  return new Map([...kept].filter(([place]) => isListed(place)));
}

export function useOpenDiffs(
  workspace: WorkspaceRef | null,
  isListed: (place: string) => boolean,
): OpenDiffs {
  const [diffs, setDiffs] = useState<ReadonlyMap<string, OpenDiff>>(new Map());
  const [opened, setOpened] = useState<OpenedFiles>(new Map());
  const here = workspace === null ? null : workspacePlace(workspace);
  const diff = here === null ? null : (diffs.get(here) ?? null);
  const diffPlace = diff === null ? null : changesPlace(diff.workspace, diff.view);
  const open = useCallback(
    (view: ChangesView, path: string) => {
      if (workspace === null) return;
      setDiffs((current) =>
        listedOnly(current, isListed).set(workspacePlace(workspace), {
          workspace,
          view,
          path,
          followed: false,
        }),
      );
    },
    [workspace, isListed],
  );
  const follow = useCallback(
    (path: string) => {
      if (here === null) return;
      setDiffs((current) => {
        const shown = current.get(here);
        if (shown === undefined || shown.path === path) return current;
        return new Map(current).set(here, { ...shown, path, followed: true });
      });
    },
    [here],
  );
  const close = useCallback(() => {
    if (here === null) return;
    setDiffs((current) => {
      const next = new Map(current);
      next.delete(here);
      return next;
    });
  }, [here]);
  const see = useCallback(
    (file: ChangedFile, shown: FileSides["kind"]) => {
      if (diffPlace === null) return;
      setOpened((current) => {
        const next = markOpened(current, diffPlace, file, shown);
        return next === current
          ? current
          : listedOnly(next, (place) => isListed(place.slice(0, place.lastIndexOf("/"))));
      });
    },
    [diffPlace, isListed],
  );
  return { diff, opened, open, follow, close, see };
}
