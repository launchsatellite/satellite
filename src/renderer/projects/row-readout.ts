import type { PullRequestFound } from "../../shared/bridge-contract.ts";
import { nothingBlocks } from "../pull-request/ready-rows.ts";
import type { PixelState } from "../ui/status-pixel.tsx";

export type RowReadout = "merged" | "ready" | "number" | "processes" | "ahead";

export function readsReady(pullRequest: PullRequestFound | null, pixel: PixelState): boolean {
  return pixel !== "needs-you" && nothingBlocks(pullRequest);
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
