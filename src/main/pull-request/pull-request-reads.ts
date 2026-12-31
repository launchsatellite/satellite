import { setTimeout as delay } from "node:timers/promises";
import type {
  BridgeResponse,
  PullRequestAnswer,
  PullRequestDetail,
  PullRequestFound,
  PullRequestNeed,
  PullRequestTrouble,
  WorkspaceRef,
} from "../../shared/bridge-contract.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import type { BridgeHandlers, BridgeOwner } from "../bridge/registry.ts";
import { currentBranch } from "../changes/change-base.ts";
import { waitForReads, type ActiveRead } from "../changes/changes-handlers.ts";
import type { Needing } from "../inbox/notices.ts";
import { AbandonedRun, runTool, ToolStopped, type ToolRun } from "../platform/tools.ts";
import type { ProjectStore } from "../projects/project-list.ts";
import { sessionFolder } from "../sessions/session-folder.ts";
import { defaultStart } from "../workspaces/create-steps.ts";
import type { RunEvents } from "./check-result.ts";
import {
  logArguments,
  runEventsArguments,
  threadsArguments,
  viewArguments,
  type PullRequestPlace,
} from "./gh-arguments.ts";
import { ghFailure } from "./gh-failure.ts";
import { createPace } from "./gh-pace.ts";
import {
  failedLines,
  parseConversation,
  parseRunEvents,
  parseView,
  type Conversation,
} from "./pull-request-parse.ts";
import { branchFacts, isPushed, type BranchFacts } from "./pushed-branch.ts";

export interface PullRequests {
  handlers: Pick<BridgeHandlers, "pullRequest.read" | "pullRequest.log">;
  baseOf(workspace: WorkspaceRef, branch: string): string | null;
  dismiss(workspace: WorkspaceRef, owner: BridgeOwner): void;
  stopReads(covers: (folder: string) => boolean): Promise<void>;
  stopAll(): Promise<void>;
  sweepStale(): Promise<void>;
}

interface Options {
  home: string;
  store: ProjectStore;
  onNeeding: (needing: readonly Needing[]) => void;
  sweepEveryMs?: number;
  now?: () => number;
  after?: (ms: number) => Promise<void>;
}

interface KnownBase {
  branch: string;
  base: string;
}

interface Remembered {
  answer: PullRequestAnswer;
  at: number;
  folder: string;
  workspace: WorkspaceRef;
  kept: PullRequestFound | null;
  base: KnownBase | null;
  branch: string | null;
  place: PullRequestPlace | null;
  verified: string | null;
  jobs: ReadonlySet<string>;
  failures: number;
  holdUntil: number;
}

interface Running {
  detail: boolean;
  answer: Promise<PullRequestAnswer>;
}

type Absence = Extract<PullRequestAnswer, { kind: "absent" }>;
type Failure = PullRequestTrouble | Absence["reason"];

const viewMs = 20_000;
const threadsMs = 20_000;
const logMs = 30_000;
const reuseMs = 10_000;
const staleMs = 360_000;
const settledTroubles = new Set<PullRequestTrouble>([
  "signed-out",
  "gh-missing",
  "gh-old",
  "other-host",
]);
const firstHoldMs = 60_000;
const longestHoldMs = 1_800_000;
const transient = new Set<PullRequestTrouble>(["offline", "hung", "failed", "rate-limited"]);
const gone = "That workspace's folder is gone, so Satellite can't read its pull request.";
const archiving = "Satellite is archiving that workspace, so its pull request can't be read.";
const sentences = { gone, archiving };

function isSettled(answer: PullRequestAnswer): boolean {
  return answer.kind === "unavailable" && settledTroubles.has(answer.reason);
}

function isRateLimited(answer: PullRequestAnswer): boolean {
  return answer.kind === "unavailable" && answer.reason === "rate-limited";
}

function addressKey({ host, owner, repo, number }: PullRequestPlace): string {
  return `${host}/${owner}/${repo}#${String(number)}`;
}

function needsOf({ needs }: { needs: readonly PullRequestNeed[] }): string {
  return needs.join(" ");
}

function keyOf({ projectId, workspace }: WorkspaceRef): string {
  return `${projectId}/${workspace}`;
}

function unavailable(reason: PullRequestTrouble): PullRequestAnswer {
  return { kind: "unavailable", reason };
}

function absent(reason: Absence["reason"]): Absence {
  return { kind: "absent", reason };
}

export function knownBase(answer: PullRequestAnswer, before: KnownBase | null): KnownBase | null {
  if (answer.kind === "unavailable") return before;
  if (answer.kind === "absent" || answer.branch === null || answer.base === null) return null;
  return { branch: answer.branch, base: answer.base };
}

async function settledAbsence(
  found: Absence,
  root: string,
  workspace: WorkspaceRef,
  branch: string | null,
  signal: AbortSignal,
): Promise<Absence> {
  if (found.reason === "target") return found;
  const start = await defaultStart(root, undefined, signal);
  const local = start?.remote === null && start.remotes === 0;
  const target = local
    ? workspace.workspace === "main"
      ? branch
      : await currentBranch(root, signal)
    : start !== undefined && start.remote !== null
      ? start.branch
      : null;
  return typeof target === "string" && target === branch ? absent("target") : found;
}

function troubleOf(failure: Failure): PullRequestTrouble {
  return failure === "none" || failure === "not-pushed" || failure === "target"
    ? "failed"
    : failure;
}

async function runGh(
  args: readonly string[],
  folder: string,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<{ run: ToolRun } | { failure: Failure; oversize?: boolean }> {
  try {
    const run = await runTool("gh", args, { cwd: folder, timeoutMs, signal });
    if (run === undefined) return { failure: ghFailure(undefined, undefined) };
    return run.exitCode === 0 ? { run } : { failure: ghFailure(run, undefined) };
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof ToolStopped) {
      return { failure: ghFailure(undefined, error.reason), oversize: error.reason === "output" };
    }
    if (error instanceof AbandonedRun) return { failure: "hung" };
    return { failure: "failed" };
  }
}

function sameRepository(
  left: { owner: string; repo: string },
  right: { owner: string; repo: string },
): boolean {
  return (
    left.owner.toLowerCase() === right.owner.toLowerCase() &&
    left.repo.toLowerCase() === right.repo.toLowerCase()
  );
}

function belongsTo(
  { found, from, place }: NonNullable<ReturnType<typeof parseView>>,
  branch: string | null,
  facts: BranchFacts,
): boolean {
  if (facts.isDefault || found.head === null) return false;
  if (found.base !== null && found.base === branch) return false;
  if (!found.crossRepository) return found.head === branch || found.head === facts.upstream;
  const upstream = facts.upstreamRepository;
  if (found.head !== facts.upstream || upstream === null) return false;
  if (sameRepository(upstream, place)) return false;
  return (
    upstream.writtenHost === null ||
    (upstream.writtenHost === place.host && sameRepository(upstream, from))
  );
}

export function createPullRequests({
  home,
  store,
  onNeeding,
  sweepEveryMs,
  now = () => performance.now(),
  after = (ms) => delay(ms),
}: Options): PullRequests {
  const pace = createPace({ now, after });
  const memory = new Map<string, Remembered>();
  const running = new Map<string, Running>();
  const owners = new Map<string, BridgeOwner>();
  const active = new Set<ActiveRead>();
  const logging = new Map<string, Promise<BridgeResponse<"pullRequest.log">>>();
  const lastLogs = new Map<string, { at: number; answer: BridgeResponse<"pullRequest.log"> }>();
  let told = "";
  const dismissed = new Map<string, { owner: BridgeOwner; needs: string }>();
  const toldPages = new Map<BridgeOwner, string>();

  const tellPages = (needing: readonly (Needing & { needs: readonly PullRequestNeed[] })[]) => {
    const pages = new Set([...toldPages.keys(), ...needing.map(({ owner }) => owner)]);
    for (const page of pages) {
      const own = needing
        .filter(({ owner }) => owner === page)
        .map(({ workspace, needs }) => ({ workspace, needs: [...needs] }));
      const signature = JSON.stringify(own);
      if (toldPages.get(page) === signature) continue;
      if (own.length === 0) toldPages.delete(page);
      else toldPages.set(page, signature);
      page.emit("pullRequests.needing", { needing: own });
    }
  };

  const tellNeeding = () => {
    const needing = [...memory].flatMap(([key, { kept, workspace }]) => {
      const owner = owners.get(key);
      return owner !== undefined && kept !== null && kept.needs.length > 0
        ? [{ workspace, owner, reason: "pull-request" as const, needs: kept.needs }]
        : [];
    });
    tellPages(needing);
    const current = new Map(needing.map((entry) => [keyOf(entry.workspace), needsOf(entry)]));
    for (const [key, { owner, needs }] of dismissed) {
      if (current.get(key) !== needs || owners.get(key) !== owner) dismissed.delete(key);
    }
    const counted = needing.filter((entry) => !dismissed.has(keyOf(entry.workspace)));
    const signature = counted
      .map(({ workspace, owner }) => `${keyOf(workspace)}@${String(owner.id)}`)
      .join("\n");
    if (signature === told) return;
    told = signature;
    onNeeding(counted.map(({ workspace, owner, reason }) => ({ workspace, owner, reason })));
  };

  const remember = (
    key: string,
    base: Pick<Remembered, "folder" | "workspace">,
    {
      answer,
      place,
      verified,
      branch,
    }: Pick<Remembered, "answer" | "place" | "verified" | "branch">,
  ) => {
    const before = memory.get(key);
    const limited = isRateLimited(answer);
    const failed = answer.kind === "unavailable" && !limited;
    const keeps =
      answer.kind === "unavailable" &&
      transient.has(answer.reason) &&
      before !== undefined &&
      (branch === null || before.branch === branch);
    const kept = answer.kind === "found" ? answer : keeps ? before.kept : null;
    const held = limited ? (before?.failures ?? 0) : 0;
    const failures = failed ? (before?.failures ?? 0) + 1 : held;
    const hold = Math.min(firstHoldMs * 2 ** (failures - 1), longestHoldMs);
    memory.set(key, {
      ...base,
      answer,
      at: now(),
      kept,
      base: knownBase(answer, before?.base ?? null),
      branch: keeps ? before.branch : branch,
      place: answer.kind === "found" ? place : keeps ? before.place : null,
      verified: answer.kind === "found" ? verified : keeps ? before.verified : null,
      jobs:
        answer.kind === "found"
          ? new Set(answer.checks.flatMap((check) => (check.job === null ? [] : [check.job])))
          : keeps
            ? before.jobs
            : new Set(),
      failures,
      holdUntil: failed ? now() + hold : 0,
    });
    tellNeeding();
  };

  const rememberLog = (
    workspaceKey: string,
    asked: string,
    answer: BridgeResponse<"pullRequest.log">,
  ) => {
    for (const key of lastLogs.keys()) {
      if (key.startsWith(`${workspaceKey}/`)) lastLogs.delete(key);
    }
    lastLogs.set(asked, { at: now(), answer });
  };

  const askGh = async (...asked: Parameters<typeof runGh>): ReturnType<typeof runGh> => {
    if (pace.paused()) return { failure: "rate-limited" };
    const result = await runGh(...asked);
    if ("failure" in result && result.failure === "rate-limited") pace.pause();
    return result;
  };

  const askConversation = async (
    place: PullRequestPlace,
    head: string,
    detail: boolean,
    folder: string,
    signal: AbortSignal,
  ): Promise<Conversation | { failure: PullRequestTrouble }> => {
    const result = await pace.run(
      () => askGh(threadsArguments(place, head, detail), folder, threadsMs, signal),
      { signal, asked: detail },
    );
    if ("failure" in result) return { failure: troubleOf(result.failure) };
    return parseConversation(result.run.stdout, detail) ?? { failure: "failed" };
  };

  const readNumber = async (
    number: number,
    folder: string,
    signal: AbortSignal,
    asked: boolean,
  ): Promise<{ stdout: string } | { failure: PullRequestTrouble }> => {
    const result = await pace.run(() => askGh(viewArguments(number), folder, viewMs, signal), {
      signal,
      asked,
    });
    if ("failure" in result) return { failure: troubleOf(result.failure) };
    return { stdout: result.run.stdout };
  };

  const readRunEvents = async (
    place: PullRequestPlace,
    headOid: string | null,
    folder: string,
    signal: AbortSignal,
    asked: boolean,
  ): Promise<{ events: RunEvents } | { failure: PullRequestTrouble }> => {
    if (headOid === null) return { events: new Map() };
    const result = await pace.run(
      () => askGh(runEventsArguments(place, headOid), folder, viewMs, signal),
      { signal, asked },
    );
    if ("failure" in result) return { failure: troubleOf(result.failure) };
    const events = parseRunEvents(result.run.stdout);
    return events === null ? { failure: "failed" } : { events };
  };

  const readView = async (
    folder: string,
    detail: boolean,
    signal: AbortSignal,
    known: string | null,
  ): Promise<{
    answer: PullRequestAnswer;
    place: PullRequestPlace | null;
    verified: string | null;
    branch: string | null;
  }> => {
    let branch: string | null = null;
    const nothing = (answer: PullRequestAnswer) => ({
      answer,
      place: null,
      verified: null,
      branch,
    });
    const viewed = await pace.run(
      async () => {
        const current = await currentBranch(folder, signal);
        if (current === undefined) return { failure: "failed" as const };
        branch = current;
        const facts = await branchFacts(folder, branch, signal);
        if (facts === undefined) return { failure: "failed" as const };
        if (facts.isDefault) return { failure: "target" as const };
        const pushed = await isPushed(folder, branch, facts, signal);
        if (pushed === undefined) return { failure: "failed" as const };
        if (!pushed) return { failure: "not-pushed" as const };
        const result = await askGh(viewArguments(), folder, viewMs, signal);
        if ("failure" in result) return result;
        return { run: result.run, branch, facts };
      },
      { signal, asked: detail },
    );
    if ("failure" in viewed) {
      if (
        viewed.failure === "none" ||
        viewed.failure === "not-pushed" ||
        viewed.failure === "target"
      ) {
        return nothing(absent(viewed.failure));
      }
      return nothing(unavailable(viewed.failure));
    }
    let { stdout } = viewed.run;
    let parsed = parseView(stdout);
    if (parsed === null) return nothing(unavailable("failed"));
    if (parsed.found.base !== null && parsed.found.base === viewed.branch) {
      return nothing(absent("target"));
    }
    if (!belongsTo(parsed, viewed.branch, viewed.facts) || parsed.found.head === null) {
      return nothing(absent("none"));
    }
    const head = parsed.found.head;
    let conversation: Conversation | null = null;
    if (detail || known !== addressKey(parsed.place)) {
      const asked = await askConversation(parsed.place, head, detail, folder, signal);
      if ("failure" in asked) return nothing(unavailable(asked.failure));
      conversation = asked;
      const number = parsed.found.number;
      if (!asked.candidates.some((candidate) => candidate.number === number && candidate.trusted)) {
        const trusted = asked.candidates.filter((candidate) => candidate.trusted);
        const here = !parsed.found.crossRepository;
        const better =
          trusted.find((candidate) => candidate.here === here && candidate.open) ??
          trusted.find((candidate) => candidate.here === here) ??
          trusted.find((candidate) => candidate.open) ??
          trusted[0];
        if (better === undefined) return nothing(absent("none"));
        const numbered = await readNumber(better.number, folder, signal, detail);
        if ("failure" in numbered) return nothing(unavailable(numbered.failure));
        const again = parseView(numbered.stdout);
        if (again === null) return nothing(unavailable("failed"));
        if (
          again.place.host !== parsed.place.host ||
          !sameRepository(again.place, parsed.place) ||
          !sameRepository(again.from, parsed.from) ||
          !belongsTo(again, viewed.branch, viewed.facts)
        ) {
          return nothing(absent("none"));
        }
        parsed = again;
        stdout = numbered.stdout;
        conversation = null;
        if (detail) {
          const own = await askConversation(again.place, head, true, folder, signal);
          if ("failure" in own) return nothing(unavailable(own.failure));
          conversation = own;
        }
      }
    }
    if (parsed.hidesFailure) {
      const { place, found } = parsed;
      const read = await readRunEvents(place, found.headOid, folder, signal, detail);
      if ("failure" in read) return nothing(unavailable(read.failure));
      parsed = parseView(stdout, read.events) ?? parsed;
    }
    const { found } = parsed;
    const verified = addressKey(parsed.place);
    if (!detail) {
      return { answer: { ...found, detail: null, branch }, place: parsed.place, verified, branch };
    }
    const read: PullRequestDetail = conversation?.detail ?? {
      kind: "unavailable",
      reason: "failed",
    };
    return { answer: { ...found, detail: read, branch }, place: parsed.place, verified, branch };
  };

  const answerFrom = (
    held: Remembered,
    detail: boolean,
    fresh: boolean,
  ): PullRequestAnswer | undefined => {
    const { answer } = held;
    if (fresh || (isRateLimited(answer) && !pace.paused())) return undefined;
    const enough =
      !detail ||
      isSettled(answer) ||
      answer.kind === "absent" ||
      (answer.kind === "found" && answer.detail !== null);
    if (now() - held.at < reuseMs && enough) return answer;
    if (!detail && answer.kind === "unavailable" && now() < held.holdUntil) return answer;
    return undefined;
  };

  const start = (
    key: string,
    workspace: WorkspaceRef,
    folder: string,
    detail: boolean,
  ): Running => {
    const controller = new AbortController();
    const read: ActiveRead = { controller, folder, done: Promise.resolve() };
    active.add(read);
    const answer = (async () => {
      const result = await readView(
        folder,
        detail,
        controller.signal,
        memory.get(key)?.verified ?? null,
      );
      controller.signal.throwIfAborted();
      const held = memory.get(key);
      const unseen = held === undefined || held.kept === null || held.branch !== result.branch;
      const limited = isRateLimited(result.answer) && unseen;
      const absence = result.answer.kind === "absent" ? result.answer : absent("none");
      const settled =
        result.answer.kind === "absent" || limited
          ? await settledAbsence(
              absence,
              (await store.project(workspace.projectId)).path,
              workspace,
              result.branch,
              controller.signal,
            )
          : null;
      const answer =
        settled === null || (limited && settled.reason !== "target") ? result.answer : settled;
      controller.signal.throwIfAborted();
      remember(key, { folder, workspace }, { ...result, answer });
      return answer;
    })().finally(() => {
      active.delete(read);
      if (running.get(key)?.answer === answer) running.delete(key);
    });
    read.done = answer.then(
      () => undefined,
      () => undefined,
    );
    const entry = { detail, answer };
    running.set(key, entry);
    return entry;
  };

  const logOf = async (
    place: PullRequestPlace,
    job: string,
    folder: string,
    owner: string,
  ): Promise<BridgeResponse<"pullRequest.log">> => {
    const controller = new AbortController();
    const read: ActiveRead = { controller, folder, done: Promise.resolve() };
    active.add(read);
    try {
      const result = await pace.run(
        () => askGh(logArguments(place, job), folder, logMs, controller.signal),
        { signal: controller.signal, lane: "log", owner },
      );
      if ("failure" in result) {
        if (result.oversize === true) return { kind: "too-large" };
        const reason = troubleOf(result.failure);
        return { kind: "unavailable", reason };
      }
      const { lines, more } = failedLines(result.run.stdout);
      return lines.length === 0 ? { kind: "empty" } : { kind: "lines", lines, more };
    } finally {
      active.delete(read);
    }
  };

  let closing = false;

  const sweepStale = async () => {
    const stale = [...memory].filter(
      ([key, held]) =>
        !closing &&
        !running.has(key) &&
        held.kept?.state === "open" &&
        now() - held.at >= staleMs &&
        now() >= held.holdUntil,
    );
    for (const [key, held] of stale) {
      if (closing || pace.paused()) return;
      if (running.has(key) || memory.get(key) !== held) continue;
      await start(key, held.workspace, held.folder, false).answer.catch(() => undefined);
    }
  };
  const sweeper =
    sweepEveryMs === undefined
      ? undefined
      : setInterval(() => {
          void sweepStale();
        }, sweepEveryMs);
  sweeper?.unref();

  return {
    sweepStale,
    baseOf(workspace, branch) {
      const known = memory.get(keyOf(workspace))?.base;
      return known?.branch === branch ? known.base : null;
    },
    dismiss(workspace, owner) {
      const key = keyOf(workspace);
      const needs = memory.get(key)?.kept?.needs ?? [];
      if (owners.get(key) !== owner || needs.length === 0) return;
      dismissed.set(key, { owner, needs: needsOf({ needs }) });
      tellNeeding();
    },
    handlers: {
      "pullRequest.read": async ({ workspace, detail, fresh = false }, owner) => {
        const key = keyOf(workspace);
        if (owners.get(key) !== owner) {
          owners.set(key, owner);
          if (memory.has(key)) tellNeeding();
        }
        let folder = await sessionFolder(home, store, workspace, sentences);
        let joined = running.get(key);
        if (joined !== undefined && !joined.detail && detail) {
          await joined.answer.catch(() => undefined);
          folder = await sessionFolder(home, store, workspace, sentences);
          joined = running.get(key);
        }
        if (joined !== undefined && (joined.detail || !detail)) return joined.answer;
        const held = memory.get(key);
        if (held !== undefined) {
          const reused = answerFrom(held, detail, fresh);
          if (reused !== undefined) return reused;
        }
        return start(key, workspace, folder, detail).answer;
      },
      "pullRequest.log": async ({ workspace, job }) => {
        const folder = await sessionFolder(home, store, workspace, sentences);
        const held = memory.get(keyOf(workspace));
        if (held === undefined || held.place === null || !held.jobs.has(job)) {
          throw new BridgeFailure("not-found", "That check is not on this pull request.");
        }
        if (pace.paused()) return { kind: "unavailable", reason: "rate-limited" };
        const asked = `${keyOf(workspace)}/${job}`;
        const recent = lastLogs.get(asked);
        if (recent !== undefined && now() - recent.at < reuseMs) return recent.answer;
        const joined = logging.get(asked);
        if (joined !== undefined) return joined;
        const answer = logOf(held.place, job, folder, keyOf(workspace)).then((got) => {
          if (got.kind !== "unavailable") rememberLog(keyOf(workspace), asked, got);
          return got;
        });
        logging.set(asked, answer);
        void answer
          .finally(() => {
            logging.delete(asked);
          })
          .catch(() => undefined);
        return answer;
      },
    },
    async stopReads(covers) {
      const stopping = [...active].filter(
        (read) => read.folder !== undefined && covers(read.folder),
      );
      for (const read of stopping) read.controller.abort(new BridgeFailure("not-found", gone));
      for (const [key, held] of memory) {
        if (!covers(held.folder)) continue;
        memory.delete(key);
        owners.delete(key);
        for (const asked of lastLogs.keys()) {
          if (asked.startsWith(`${key}/`)) lastLogs.delete(asked);
        }
      }
      tellNeeding();
      await waitForReads(stopping);
    },
    async stopAll() {
      closing = true;
      clearInterval(sweeper);
      const stopping = [...active];
      for (const read of stopping)
        read.controller.abort(new BridgeFailure("refused", "Satellite is closing."));
      await waitForReads(stopping);
    },
  };
}
