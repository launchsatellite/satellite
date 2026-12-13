import { useSyncExternalStore } from "react";

const tickMs = 1000;
const listeners = new Set<() => void>();

let now = Date.now();
let timer: number | undefined;

function tick(): void {
  now = Date.now();
  for (const listener of listeners) listener();
}

function schedule(): void {
  const runs = listeners.size > 0 && !document.hidden;
  if (runs && timer === undefined) {
    tick();
    timer = window.setInterval(tick, tickMs);
  } else if (!runs && timer !== undefined) {
    window.clearInterval(timer);
    timer = undefined;
  }
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) document.addEventListener("visibilitychange", schedule);
  listeners.add(listener);
  schedule();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) document.removeEventListener("visibilitychange", schedule);
    schedule();
  };
}

function read(): number {
  if (timer === undefined && Date.now() - now >= tickMs) now = Date.now();
  return now;
}

export function useSharedNow(): number {
  return useSyncExternalStore(subscribe, read);
}
