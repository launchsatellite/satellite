import type { PullRequestFound } from "../../shared/bridge-contract.ts";
import { readoutPixel } from "../pull-request/pull-request-words.ts";
import { nothingBlocks } from "../pull-request/ready-rows.ts";
import { mostUrgentPixel } from "../sessions/session-pixel.ts";
import type { PixelState } from "../ui/status-pixel.tsx";

export type RowReadout = "merged" | "ready" | "number" | "processes" | "ahead";

export function readsReady(pullRequest: PullRequestFound | null, pixel: PixelState): boolean {
  return pixel !== "needs-you" && nothingBlocks(pullRequest);
}

export function rowPixel(pullRequest: PullRequestFound | null, pixel: PixelState): PixelState {
  if (readsReady(pullRequest, pixel)) return "ready";
  if (pullRequest === null || pullRequest.state === "merged") return pixel;
  const checks = readoutPixel(pullRequest);
  return mostUrgentPixel([pixel, checks === "ready" ? "idle" : checks]);
}

export function rowReadout(
  pullRequest: PullRequestFound | null,
  pixel: PixelState,
  processes: number,
  ahead: boolean,
): RowReadout | null {
  if (pullRequest?.state === "merged") return "merged";
  if (readsReady(pullRequest, pixel)) return "ready";
  if (pullRequest !== null) return "number";
  if (processes > 0) return "processes";
  return ahead ? "ahead" : null;
}
