import { quietMs, type CloudCopy } from "./cloud-copy.ts";
import type { CopyReport } from "./kit-calls.ts";

export function hasWorkingAgent({ sessions }: Pick<CopyReport, "sessions">): boolean {
  return sessions.some((one) => one.state === "running" && one.status === "working");
}

export function quietAt(
  quiet: CloudCopy["quiet"],
  startedAt: number,
  report: Pick<CopyReport, "at" | "activeAt" | "sessions" | "setup" | "step">,
  now: number,
): number | null {
  if (report.step === "clone" || report.setup === "running" || hasWorkingAgent(report)) return null;
  const idleMs = Math.max(0, report.at - report.activeAt);
  return Math.max(startedAt, now - idleMs) + quietMs[quiet];
}
