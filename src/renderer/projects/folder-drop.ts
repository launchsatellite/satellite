import { useCallback } from "react";
import { useFileDrop } from "../ui/file-drop.tsx";
import type { Notify } from "../ui/toast.tsx";

interface FolderDropOptions<Zone extends string> {
  zoneOf: (target: Node) => Zone | null;
  onFolder: (path: string) => void;
  notify: Notify;
}

export const folderDropLabel = "Drop a folder to add it as a project";
const oneAtATime = "Drop one folder at a time.";
const unreadable = "Satellite couldn't read where that came from. Use Add a project instead.";

export function useFolderDrop<Zone extends string>({
  zoneOf,
  onFolder,
  notify,
}: FolderDropOptions<Zone>): Zone | null {
  const onFiles = useCallback(
    (files: File[]) => {
      if (files.length > 1) {
        notify(oneAtATime, "error");
        return;
      }
      const path = window.satellite.pathForFile(files[0]);
      if (path === "") {
        notify(unreadable, "error");
        return;
      }
      onFolder(path);
    },
    [onFolder, notify],
  );
  return useFileDrop(zoneOf, onFiles);
}
