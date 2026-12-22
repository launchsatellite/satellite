import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
let isOutdated = false;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function hearVersion(served: string | null): void {
  if (served === null || (served !== satelliteVersion) === isOutdated) return;
  isOutdated = !isOutdated;
  for (const listener of listeners) listener();
}

export function useIsOutdated(): boolean {
  return useSyncExternalStore(subscribe, () => isOutdated);
}
