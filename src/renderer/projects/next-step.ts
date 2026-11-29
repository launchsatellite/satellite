import type { PullRequestNeed, SessionStatus } from "../../shared/bridge-contract.ts";
import { nothingBlocks } from "../pull-request/ready-rows.ts";
import { foundOf, type PullRequestEntry } from "../pull-request/use-pull-requests.ts";

export type NextStepKind = "archive" | "failed" | "blocked" | "review" | "merge";

interface PullRequestFacts {
  answered: boolean;
  current: boolean;
  merged: boolean;
  needs: readonly PullRequestNeed[];
  clear: boolean;
}

export interface NextStepFacts extends PullRequestFacts {
  sessions: readonly { status: SessionStatus; hooksOff: boolean }[];
  nestedAlone: boolean;
  archivable: boolean;
  holds: boolean;
  unopened: boolean | null;
  unreadable: boolean;
  whole: boolean;
  uncommitted: number | null;
  unpushed: number | null;
}

export const nextStepLabels: Record<NextStepKind, string> = {
  archive: "Archive",
  failed: "See what failed",
  blocked: "See what blocks",
  review: "Review changes",
  merge: "Merge on GitHub",
};

export function pullRequestFacts(
  entry: PullRequestEntry | undefined,
  branch: string | null,
): PullRequestFacts {
  const found = branch !== null && entry?.branch === branch ? foundOf(entry) : null;
  return {
    answered: entry !== undefined && entry.answer !== null,
    current: found !== null && entry?.answer === found,
    merged: found?.state === "merged",
    needs: found?.needs ?? [],
    clear: found !== null && nothingBlocks(found) && URL.parse(found.url)?.protocol === "https:",
  };
}

export function nextStep(facts: NextStepFacts): NextStepKind | null {
  const { current, nestedAlone, needs, unopened } = facts;
  const busy = facts.sessions.some(
    ({ status, hooksOff }) => hooksOff || status === "working" || status === "needs-you",
  );
  if (busy || !facts.answered) return null;
  if (facts.merged) {
    return current && facts.archivable && !facts.holds && !nestedAlone ? "archive" : null;
  }
  if (current && needs.includes("checks")) return "failed";
  if (current && needs.length > 0) return "blocked";
  if (nestedAlone) return null;
  if (unopened === true) return "review";
  const reviewed = unopened === false && !facts.unreadable && facts.whole;
  const pushed = facts.uncommitted === 0 && facts.unpushed === 0;
  return current && facts.clear && reviewed && pushed ? "merge" : null;
}
