import { useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import type {
  ChangedFile,
  ChangesList,
  FileRead,
  WorkspaceRef,
} from "../../shared/bridge-contract.ts";
import { CommandButton } from "../commands/commands-context.tsx";
import { FilePane } from "./file-pane.tsx";
import { FileTree } from "./file-tree.tsx";
import type { useFileTabs } from "./use-file-tabs.ts";
import { useFiles } from "./use-files.ts";
import { useFolders } from "./use-folders.ts";

interface FilesViewProps {
  workspace: WorkspaceRef;
  treeShown: boolean;
  tabs: ReturnType<typeof useFileTabs>;
  list: ChangesList | undefined;
  finished: string;
  paneHost: HTMLElement | null;
  onShown: (shown: ShownFile | null) => void;
}

export interface ShownFile {
  path: string;
  kind: FileRead["kind"];
}

const noFolders: readonly string[] = [];

export function FilesView({
  workspace,
  treeShown,
  tabs,
  list,
  finished,
  paneHost,
  onShown,
}: FilesViewProps) {
  const activePath = tabs.active === null ? undefined : tabs.paths[tabs.active];
  const { open, setOpen, closeAll } = useFolders(workspace);
  const { listings, file, listError, fileError } = useFiles(
    workspace,
    treeShown ? open : noFolders,
    activePath,
    finished,
  );
  useEffect(() => {
    const gone = open.filter((path) => path !== "" && listings.get(path)?.state === "missing");
    if (gone.length > 0) closeAll(gone);
  }, [open, listings, closeAll]);
  const shownPath = file?.path;
  const shownKind = file?.read.kind;
  useEffect(() => {
    onShown(
      shownPath === undefined || shownKind === undefined
        ? null
        : { path: shownPath, kind: shownKind },
    );
    return () => {
      onShown(null);
    };
  }, [shownPath, shownKind, onShown]);
  const changes = list?.changes;
  const changed = useMemo(() => {
    const files = changes?.kind === "files" ? changes.files : [];
    return new Map<string, ChangedFile>(files.map((file) => [file.path, file]));
  }, [changes]);
  return (
    <>
      {treeShown && (
        <div data-testid="files" className="flex flex-col">
          <div className="flex flex-none px-4 pb-1">
            <CommandButton
              command="files.open"
              variant="secondary"
              size="small"
              testId="files-find"
              label="Find a file"
            >
              Find a file
            </CommandButton>
          </div>
          {listError !== null && (
            <p data-testid="files-error" role="status" className="px-4 py-1 text-[12px] text-fg2">
              {listError}
            </p>
          )}
          <FileTree
            open={open}
            listings={listings}
            changed={changed}
            selected={activePath}
            onToggle={setOpen}
            onOpenFile={tabs.open}
          />
        </div>
      )}
      {paneHost !== null &&
        createPortal(
          <>
            {fileError !== null && (
              <p
                data-testid="file-error"
                role="status"
                className="flex-none border-b border-line px-3 py-2 text-[12px] text-fg2"
              >
                {fileError}
              </p>
            )}
            <div className="min-h-0 flex-1">
              <FilePane file={file} path={activePath} />
            </div>
          </>,
          paneHost,
        )}
    </>
  );
}
