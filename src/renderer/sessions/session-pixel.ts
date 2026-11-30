import type { SessionStatus } from "../../shared/bridge-contract.ts";
import type { PixelState } from "../ui/status-pixel.tsx";

export type ShownStatus = SessionStatus | "running";
export type SeenTurns = ReadonlyMap<string, number>;

const urgency: readonly PixelState[] = ["needs-you", "ready", "working", "done", "running"];
const labels: Partial<Record<PixelState, string>> = {
  running: "Running",
  working: "Working",
  "needs-you": "Needs you",
  ready: "Nothing blocks",
  done: "Done",
};

export function pixelLabel(state: PixelState): string | undefined {
  return labels[state];
}

export function pixelOf(status: ShownStatus): PixelState {
  return status === "stopped" ? "idle" : status;
}

export function mostUrgentPixel(pixels: readonly PixelState[]): PixelState {
  return urgency.find((state) => pixels.includes(state)) ?? "idle";
}

export function mostUrgent(statuses: readonly ShownStatus[]): PixelState {
  return mostUrgentPixel(statuses.map(pixelOf));
}

export function shownStatus(
  tab: { key: string; status: ShownStatus; since: number },
  seen: SeenTurns,
): ShownStatus {
  return tab.status === "done" && seen.get(tab.key) === tab.since ? "idle" : tab.status;
}
