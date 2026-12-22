import type { ZoomStep } from "../../shared/bridge-contract.ts";

const smallest = -0.5;
const largest = 2;
const step = 0.5;

export function keptZoomLevel(level: number): number {
  return Math.min(largest, Math.max(smallest, Math.round(level / step) * step));
}

export function zoomLevelAfter(level: number, asked: ZoomStep): number {
  if (asked === "actual") return 0;
  return keptZoomLevel(level) + (asked === "in" ? step : -step);
}

export function zoomFactor(level: number): number {
  return 1.2 ** level;
}
