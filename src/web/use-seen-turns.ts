import { useEffect, useSyncExternalStore } from "react";
import type { Sessions } from "../renderer/sessions/use-sessions.ts";
import type { WorkspaceRef } from "../shared/bridge-contract.ts";

function onVisibility(listener: () => void): () => void {
  document.addEventListener("visibilitychange", listener);
  return () => {
    document.removeEventListener("visibilitychange", listener);
  };
}

export function useSeenTurns({ see, tabsOf }: Sessions, here: WorkspaceRef | null): void {
  const isShown = useSyncExternalStore(onVisibility, () => !document.hidden);
  const done = (here === null ? [] : tabsOf(here))
    .filter(({ status }) => status === "done")
    .map(({ key, since }) => `${key}:${String(since)}`)
    .join(" ");
  useEffect(() => {
    if (here !== null && isShown && done !== "") see(here);
  }, [here, isShown, done, see]);
}
