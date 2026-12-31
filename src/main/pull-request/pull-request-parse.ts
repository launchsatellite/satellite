import { z } from "zod";
import {
  pullRequestLimits,
  type PullRequestDetail,
  type PullRequestFound,
} from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { isBranchName } from "../../shared/workspace-name.ts";
import { checksOf, countsOf, hidesFailedRun, type RunEvents } from "./check-result.ts";
import { cutText } from "./cut-text.ts";
import { placeOf, type PullRequestPlace } from "./gh-arguments.ts";
import {
  isOwnerMemberOrCollaborator,
  needsOf,
  reviewersOf,
  type ReviewFact,
} from "./pull-request-needs.ts";

type Found = Omit<PullRequestFound, "detail" | "branch">;
type ReadDetail = Extract<PullRequestDetail, { kind: "read" }>;

const looseText = z.string().nullish().catch(undefined);
const looseCount = z.number().nullish().catch(undefined);
const looseFlag = z.boolean().nullish().catch(undefined);
const looseList = z.array(z.unknown()).nullish().catch(undefined);
const looseNode = <T extends z.ZodType>(shape: T) => shape.nullish().catch(undefined);
const viewShape = z.object({
  number: looseCount,
  url: looseText,
  state: looseText,
  isDraft: looseFlag,
  baseRefName: looseText,
  headRefName: looseText,
  headRefOid: looseText,
  headOwner: looseText,
  headRepo: looseText,
  isCrossRepository: looseFlag,
  mergeable: looseText,
  mergeStateStatus: looseText,
  reviewDecision: looseText,
  reviews: looseList,
  checks: looseList,
});
const reviewFactShape = z.object({
  state: looseText,
  commit: looseText,
  login: looseText,
  association: looseText,
  at: looseText,
});
const author = looseNode(z.object({ login: looseText }));
const connection = z.object({
  totalCount: looseCount,
  nodes: looseList,
});
const threadNode = z.object({ isResolved: looseFlag });
const candidateNode = z.object({
  number: looseCount,
  state: looseText,
  authorAssociation: looseText,
  author,
  isCrossRepository: looseFlag,
});
const threadsShape = z.object({
  data: looseNode(
    z.object({
      viewer: author,
      repository: looseNode(
        z.object({
          pullRequests: looseNode(z.object({ nodes: looseList })),
          pullRequest: looseNode(
            z.object({
              reviewThreads: looseNode(connection),
            }),
          ),
        }),
      ),
    }),
  ),
});
const eventsShape = z.object({
  data: z.object({
    repository: z.object({ object: z.object({ checkSuites: z.object({ nodes: looseList }) }) }),
  }),
});
const suiteNode = z.object({
  workflowRun: z.object({ databaseId: z.int().positive(), event: z.string().min(1) }),
});

const oidPattern = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const mergeableOf = z.enum(["mergeable", "conflicting", "unknown"]).catch("unknown");
const mergeStateOf = z
  .enum(["behind", "blocked", "clean", "dirty", "draft", "has-hooks", "unstable", "unknown"])
  .catch("unknown");
const decisionOf = z
  .enum(["approved", "changes-requested", "review-required", "none"])
  .catch("none");
const escape = String.fromCharCode(0x1b);
const bell = String.fromCharCode(0x07);
const notDrawn = new RegExp(
  `${escape}\\[[0-9;?]*[ -/]*[@-~]|${escape}\\][^${bell}${escape}\\n]*(?:${bell}|${escape}\\\\)|\\r(?=\\n)`,
  "g",
);
const timestamp = /^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/;
const errorMarker = "##[error]";
const groupMarker = "##[group]";
const groupEnd = "##[endgroup]";
const exitLine = /^Process completed with exit code -?\d+\.$/;
const blankLine = /^ *$/;
const blankCharacters = "\n\t ";

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function each<T extends z.ZodType>(
  list: readonly unknown[] | null | undefined,
  shape: T,
): z.output<T>[] {
  return (list ?? []).flatMap((item) => {
    const parsed = shape.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

function dashed(text: string | null | undefined): string {
  return (text ?? "").toLowerCase().replaceAll("_", "-");
}

function branchOf(text: string | null | undefined): string | null {
  return text !== undefined && text !== null && isBranchName(text) ? text : null;
}

function wholeCount(value: number | null | undefined): number | null {
  if (value === undefined || value === null || !Number.isInteger(value)) return null;
  return value >= 0 ? Math.min(value, 1_000_000) : null;
}

function restOf(total: number | null | undefined, kept: number): number {
  return Math.max(0, Math.min(wholeCount(total) ?? 0, 1_000_000) - kept);
}

function reviewFactsOf(list: readonly unknown[] | null | undefined): ReviewFact[] {
  return each(list, reviewFactShape).map((review) => ({
    login: review.login ?? null,
    state: review.state ?? "",
    commit: review.commit ?? null,
    association: review.association ?? null,
    at: review.at ?? null,
  }));
}

function stateOf(
  state: string | null | undefined,
  draft: boolean | null | undefined,
): Found["state"] {
  if (state === "MERGED") return "merged";
  if (state === "CLOSED") return "closed";
  return state === "OPEN" && draft === true ? "draft" : "open";
}

export function parseView(
  stdout: string,
  events?: RunEvents,
): {
  place: PullRequestPlace;
  found: Found;
  from: { owner: string; repo: string };
  hidesFailure: boolean;
} | null {
  const parsed = viewShape.safeParse(parseJson(stdout));
  if (!parsed.success) return null;
  const view = parsed.data;
  const number = view.number;
  if (number === undefined || number === null || !Number.isInteger(number) || number < 1)
    return null;
  const place = placeOf(view.url ?? "");
  if (place?.number !== number) return null;
  const headOid =
    view.headRefOid !== undefined && view.headRefOid !== null && oidPattern.test(view.headRefOid)
      ? view.headRefOid
      : null;
  const state = stateOf(view.state, view.isDraft);
  const checks = checksOf(view.checks, place, events);
  const counts = countsOf(checks);
  const mergeable = mergeableOf.parse(dashed(view.mergeable));
  const reviewers = reviewersOf(reviewFactsOf(view.reviews), headOid);
  const found: Found = {
    kind: "found",
    number,
    url: view.url ?? "",
    host: place.host,
    state,
    base: branchOf(view.baseRefName),
    head: branchOf(view.headRefName),
    crossRepository: view.isCrossRepository === true,
    mergeable,
    mergeState: mergeStateOf.parse(dashed(view.mergeStateStatus)),
    review: decisionOf.parse(dashed(view.reviewDecision)),
    reviewers: reviewers.slice(0, pullRequestLimits.reviewers),
    counts,
    needs: needsOf({ state, counts, mergeable, reviewers }),
    headOid,
    checks: checks.slice(0, pullRequestLimits.checks),
  };
  return {
    place,
    found,
    from: { owner: view.headOwner ?? "", repo: view.headRepo ?? "" },
    hidesFailure: events === undefined && hidesFailedRun(view.checks, place),
  };
}

export function parseRunEvents(stdout: string): RunEvents | null {
  const parsed = eventsShape.safeParse(parseJson(stdout));
  if (!parsed.success) return null;
  const suites = each(parsed.data.data.repository.object.checkSuites.nodes, suiteNode);
  return new Map(suites.map(({ workflowRun: run }) => [String(run.databaseId), run.event]));
}

interface Candidate {
  number: number;
  open: boolean;
  trusted: boolean;
  here: boolean;
}

export interface Conversation {
  candidates: Candidate[];
  detail: ReadDetail | null;
}

function viewerOf(login: string | null | undefined): string | null {
  return typeof login === "string" && login !== "" ? login : null;
}

function candidatesOf(
  list: readonly unknown[] | null | undefined,
  viewer: string | null,
): Candidate[] {
  const own = (login: string | null | undefined) => viewer !== null && login === viewer;
  return each(list, candidateNode).flatMap((node) =>
    typeof node.number === "number" && Number.isInteger(node.number)
      ? [
          {
            number: node.number,
            open: node.state === "OPEN",
            trusted: isOwnerMemberOrCollaborator(node.authorAssociation) || own(node.author?.login),
            here: node.isCrossRepository === false,
          },
        ]
      : [],
  );
}

function detailOf(list: z.output<typeof connection> | null | undefined): ReadDetail {
  const threads = each(list?.nodes, threadNode).slice(0, pullRequestLimits.threads);
  return {
    kind: "read",
    openThreads: threads.filter((thread) => thread.isResolved !== true).length,
    moreThreads: restOf(list?.totalCount, threads.length),
  };
}

export function parseConversation(stdout: string, detail: boolean): Conversation | null {
  const parsed = threadsShape.safeParse(parseJson(stdout));
  const data = parsed.success ? parsed.data.data : undefined;
  const repository = data?.repository;
  if (repository === undefined || repository === null) return null;
  const pullRequest = repository.pullRequest;
  return {
    candidates: candidatesOf(repository.pullRequests?.nodes, viewerOf(data?.viewer?.login)),
    detail:
      detail && pullRequest !== undefined && pullRequest !== null
        ? detailOf(pullRequest.reviewThreads)
        : null,
  };
}

function withoutOuterSpaces(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && text[start] === " ") start += 1;
  while (end > start && text[end - 1] === " ") end -= 1;
  return text.slice(start, end);
}

function lineAt(log: string, at: number): { start: number; end: number; line: string } {
  const start = at === 0 ? 0 : log.lastIndexOf("\n", at - 1) + 1;
  const newline = log.indexOf("\n", at);
  const end = newline === -1 ? log.length : newline;
  const text = log.slice(start, end).replace(timestamp, "").replaceAll("\t", " ");
  const line = text.startsWith(groupMarker) ? text.slice(groupMarker.length) : text;
  return { start, end, line };
}

function unmarked(line: string): string {
  return line.includes(errorMarker) ? withoutOuterSpaces(line.replace(errorMarker, "")) : line;
}

function errorsOf(log: string): { told: string[]; exitEnd: number | null } {
  const told: string[] = [];
  let exitEnd: number | null = null;
  let at = log.indexOf(errorMarker);
  while (at !== -1 && told.length <= pullRequestLimits.logLines) {
    const { end, line } = lineAt(log, at);
    const text = unmarked(line);
    if (exitLine.test(text)) exitEnd ??= end;
    else told.push(text);
    at = log.indexOf(errorMarker, end);
  }
  return { told, exitEnd };
}

function linesUpTo(log: string, last: number): string[] {
  const lines: string[] = [];
  let left = last;
  while (lines.length <= pullRequestLimits.logLines) {
    while (left > 0 && blankCharacters.includes(log.charAt(left - 1))) left -= 1;
    if (left === 0) break;
    const { start, line } = lineAt(log, left);
    if (!blankLine.test(line) && line !== groupEnd) lines.push(unmarked(line));
    left = start;
  }
  return lines.reverse();
}

function shownLine(line: string): { text: string; cut: boolean } {
  const { logLineChars } = pullRequestLimits;
  return cutText(visibleText(cutText(line, 2 * logLineChars).text), logLineChars);
}

export function failedLines(stdout: string): { lines: string[]; more: boolean } {
  const { logLines } = pullRequestLimits;
  const log = stdout.replace(notDrawn, "");
  const { told, exitEnd } = errorsOf(log);
  const chosen = told.length > 0 ? told : linesUpTo(log, exitEnd ?? log.length);
  const picked = told.length > 0 ? chosen.slice(0, logLines) : chosen.slice(-logLines);
  const cuts = picked.map(shownLine);
  return {
    lines: cuts.map(({ text }) => text),
    more: picked.length < chosen.length || cuts.some(({ cut }) => cut),
  };
}
