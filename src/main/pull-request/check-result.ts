import { z } from "zod";
import {
  pullRequestLimits,
  type CheckResult,
  type PullRequestCheck,
} from "../../shared/bridge-contract.ts";
import { checkedAddress } from "./checked-address.ts";
import { cutText } from "./cut-text.ts";
import type { PullRequestPlace } from "./gh-arguments.ts";

export interface CheckCounts {
  failed: number;
  pending: number;
  passed: number;
  total: number;
}

export type RunEvents = ReadonlyMap<string, string>;

interface Kept {
  check: PullRequestCheck;
  key: string;
  run: string | null;
  startedAt: string;
}

const looseText = z.string().nullish().catch(undefined);
const rawCheck = z.object({
  name: looseText,
  workflow: looseText,
  status: looseText,
  conclusion: looseText,
  context: looseText,
  state: looseText,
  url: looseText,
  startedAt: looseText,
});
const jobPath = /^\/actions\/runs\/([0-9]{1,20})\/job\/([0-9]{1,20})$/;
const queuedAfterEverything = "\uffff";
const failedConclusions = new Set(["FAILURE", "TIMED_OUT", "STARTUP_FAILURE", "ACTION_REQUIRED"]);
const rank: Record<CheckResult, number> = {
  failed: 0,
  pending: 1,
  passed: 2,
  skipped: 2,
  cancelled: 2,
  unknown: 2,
};

function statusResult(state: string | null | undefined): CheckResult {
  if (state === "SUCCESS") return "passed";
  if (state === "FAILURE" || state === "ERROR") return "failed";
  if (state === "PENDING" || state === "EXPECTED") return "pending";
  return "unknown";
}

function runResult(
  status: string | null | undefined,
  conclusion: string | null | undefined,
): CheckResult {
  if (status === undefined || status === null) return "unknown";
  if (status !== "COMPLETED") return "pending";
  if (conclusion === "SUCCESS") return "passed";
  if (conclusion === "NEUTRAL" || conclusion === "SKIPPED") return "skipped";
  if (conclusion !== undefined && conclusion !== null && failedConclusions.has(conclusion)) {
    return "failed";
  }
  if (conclusion === "CANCELLED" || conclusion === "STALE") return "cancelled";
  return "unknown";
}

function name(text: string | null | undefined): string {
  return cutText(text ?? "", pullRequestLimits.nameChars).text;
}

function actionsOf(
  address: URL | null,
  place: PullRequestPlace,
): { run: string | null; job: string | null } {
  const prefix = `/${place.owner}/${place.repo}`;
  const own = address?.host === place.host && address.pathname.startsWith(prefix);
  const [, run = null, job = null] =
    (own ? jobPath.exec(address.pathname.slice(prefix.length)) : null) ?? [];
  return { run, job };
}

function keep(raw: z.output<typeof rawCheck>, place: PullRequestPlace): Kept {
  const isStatus = raw.context !== undefined && raw.context !== null && raw.context !== "";
  const address = checkedAddress(raw.url);
  const label = name(
    raw.name !== undefined && raw.name !== null && raw.name !== "" ? raw.name : raw.context,
  );
  const workflow =
    isStatus || raw.workflow === undefined || raw.workflow === null ? null : name(raw.workflow);
  const { run, job } = actionsOf(address, place);
  const result = isStatus ? statusResult(raw.state) : runResult(raw.status, raw.conclusion);
  return {
    key: isStatus ? `status\0${label}` : `run\0${workflow ?? ""}\0${label}`,
    run,
    startedAt: !isStatus && result === "pending" ? queuedAfterEverything : (raw.startedAt ?? ""),
    check: {
      name: label,
      workflow,
      result,
      url: address === null ? null : address.href,
      job,
    },
  };
}

function compare(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function order(left: PullRequestCheck, right: PullRequestCheck): number {
  const ranked = rank[left.result] - rank[right.result];
  if (ranked !== 0) return ranked;
  const flow = compare(left.workflow ?? "", right.workflow ?? "");
  return flow === 0 ? compare(left.name, right.name) : flow;
}

function eachKept(raw: unknown, place: PullRequestPlace): Kept[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    const parsed = rawCheck.safeParse(entry);
    return parsed.success ? [keep(parsed.data, place)] : [];
  });
}

function newestOf(all: readonly Kept[]): Map<string, Kept> {
  const newest = new Map<string, Kept>();
  for (const kept of all) {
    const earlier = newest.get(kept.key);
    if (earlier === undefined || kept.startedAt >= earlier.startedAt) newest.set(kept.key, kept);
  }
  return newest;
}

export function hidesFailedRun(raw: unknown, place: PullRequestPlace): boolean {
  const all = eachKept(raw, place);
  const newest = newestOf(all);
  return all.some(({ key, run, check }) => {
    const shown = newest.get(key);
    return (
      check.result === "failed" &&
      run !== null &&
      shown !== undefined &&
      shown.run !== null &&
      shown.run !== run &&
      shown.check.result !== "failed"
    );
  });
}

export function checksOf(
  raw: unknown,
  place: PullRequestPlace,
  events?: RunEvents,
): PullRequestCheck[] {
  const all = eachKept(raw, place).map((kept) =>
    events === undefined || kept.run === null
      ? kept
      : { ...kept, key: `${kept.key}\0${events.get(kept.run) ?? kept.run}` },
  );
  return [...newestOf(all).values()].map(({ check }) => check).sort(order);
}

export function countsOf(checks: readonly PullRequestCheck[]): CheckCounts {
  const count = (...results: CheckResult[]) =>
    checks.filter(({ result }) => results.includes(result)).length;
  return {
    failed: count("failed"),
    pending: count("pending"),
    passed: count("passed", "skipped"),
    total: checks.length,
  };
}
