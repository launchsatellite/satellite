import { fitsAct, isFree, isOtherRun, movedOn, type CopyRun } from "../cloud/act-rules.ts";
import { deckId, minuteMs } from "../cloud/cloud-copy.ts";
import { quietAt } from "../cloud/copy-quiet.ts";
import { isWithin, newNetwork, widerDeck } from "../cloud/network.ts";
import { placeOf, shownCopy, type Doing, type ViewedCopy } from "../cloud/copy-view.ts";
import type { WebBase, WebCopy } from "../cloud/web-calls.ts";
import { hasFilesGone } from "../shared/cloud-choices.ts";
import type {
  BridgeErrorCode,
  BridgeRequest,
  BridgeResponse,
  BridgeResult,
  CloudCopyView,
} from "../shared/bridge-contract.ts";
import type { WebActCall, WebAddCall, WebApi, WebProblem, WebReply } from "./web-api-client.ts";

export interface Followed {
  readonly copies: readonly CloudCopyView[] | null;
  readonly unnamed: readonly WebCopy[];
  readonly busy: ReadonlySet<string>;
  readonly opened: ReadonlySet<string>;
  readonly pro: boolean;
  readonly plan: WebBase["plan"] | undefined;
  readonly adding: Adding | null;
  readonly problem: WebProblem | null;
  readonly canAsk: boolean;
}
export interface Adding {
  readonly name: string;
  readonly problem: string | null;
  readonly isUnsure: boolean;
}
export type CopyFollower = ReturnType<typeof createCopyFollower>;
export interface RunningCopy {
  readonly id: string;
  readonly session: string;
  readonly isBusy: boolean;
  readonly sessions: CloudCopyView["sessions"];
}
interface Known extends ViewedCopy {
  readonly copy: WebCopy;
  readonly hasOpened: boolean;
  readonly isUnprepared: boolean;
  readonly readAt: number;
}
interface Acting {
  readonly doing: Doing;
  hasEnded: boolean;
}
interface Reading {
  readonly stop: AbortController;
  readonly done: Promise<void>;
}
type ActRequest = BridgeRequest<"cloud.act">;
type Answer = Promise<BridgeResult<Record<string, never>>>;
type SaveAnswer = Promise<BridgeResult<BridgeResponse<"cloud.setup">>>;

type Planned = Pick<Acting, "doing"> & { readonly call: WebActCall };

const listEveryMs = minuteMs;
const reportEveryMs = 55_000;
const frontPauseMs = 1000;
const frontAgainMs = 10_000;
const frontLongestMs = minuteMs;
const quickMs = 1000;
const frontQuickMs = 3000;
const firstRetryMs = 2000;
const hiddenMs = 30_000;
const pressEveryMs = minuteMs;
const cantDo = "That copy can't do that.";
const lost = " The copy may still be made, and this page opens it once it shows.";
const lostAct = " What you asked for may still happen, and this page shows it once it does.";

export function waitAfter(
  problem: WebProblem | null,
  failures: number,
  roll: number,
): number | null {
  switch (problem?.kind) {
    case undefined:
      return listEveryMs;
    case "login":
    case "closed":
      return null;
    case "limit":
    case "refused":
    case "failed": {
      const longest = Math.min(firstRetryMs * 2 ** (failures - 1), listEveryMs);
      const wait = (longest * (1 + roll)) / 2;
      return problem.kind === "limit" ? Math.max(problem.waitMs, wait) : wait;
    }
  }
}

function refused(code: BridgeErrorCode, message: string): BridgeResult<never> {
  return { ok: false, error: { code, message } };
}

function pauseSentence(waitMs: number): string {
  const minutes = Math.max(1, Math.ceil(waitMs / minuteMs));
  const wait = minutes === 1 ? "a minute" : `${String(minutes)} minutes`;
  return `Vercel asks for a pause. Try again in ${wait}.`;
}

function resultOf(reply: WebReply<null>): BridgeResult<Record<string, never>> {
  if (reply.ok) return { ok: true, value: {} };
  if (reply.problem.kind !== "failed") return problemResult(reply.problem);
  return refused("failed", `${reply.problem.message}${lostAct}`);
}

function problemSentence(problem: WebProblem): string {
  if (problem.kind === "login") return "Your Vercel login ended. Sign in again.";
  if (problem.kind === "limit") return pauseSentence(problem.waitMs);
  return problem.message;
}

export function problemResult(problem: WebProblem): BridgeResult<never> {
  const codes = { login: "refused", closed: "refused", limit: "limit" } as const;
  const code =
    problem.kind === "refused" || problem.kind === "failed" ? "failed" : codes[problem.kind];
  return refused(code, problemSentence(problem));
}

function callOf(
  { id, kind, state, session, deletedAt }: WebCopy,
  { act, unpushed, size, madeAt }: ActRequest,
): WebActCall | undefined {
  const seen = { copy: id, state, session, madeAt };
  switch (act) {
    case "resize":
      return size === null ? undefined : { call: act, ...seen, size };
    case "remove":
      return { call: act, ...seen, unpushed, gone: hasFilesGone({ deletedAt }) };
    case "retry":
      return kind === "deck" ? undefined : { call: act, ...seen };
    case "stop":
    case "wake":
    case "restart":
      return { call: act, ...seen };
  }
}

function isMissed(problem: WebProblem): boolean {
  return problem.kind === "failed" || (problem.kind === "refused" && problem.code === "failed");
}

function unreadSentence(problem: WebProblem): string | null {
  if (problem.kind === "failed") return problem.message;
  return problem.kind === "refused" && problem.code !== "asleep" ? problem.message : null;
}

export function createCopyFollower(api: WebApi) {
  const listeners = new Set<() => void>();
  const acting = new Map<string, Acting>();
  const reading = new Map<string, Reading>();
  let known: ReadonlyMap<string, Known> | null = null;
  let plan: WebBase["plan"] | undefined;
  let adding: Adding | null = null;
  let problem: WebProblem | null = null;
  let canAsk = true;
  let followed: Followed = {
    ...{ copies: null, unnamed: [], busy: new Set(), opened: new Set(), pro: false },
    ...{ plan, adding, problem, canAsk },
  };
  let front: string | null = null;
  let frontNext: ReturnType<typeof setTimeout> | undefined;
  let asking: AbortController | undefined;
  let shown = new AbortController();
  let next: ReturnType<typeof setTimeout> | undefined;
  let hiding: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  let frontFailures = 0;
  let moves = 0;
  let heldUntil = 0;
  let planning = false;

  const isAway = (place: string): boolean => (acting.get(place)?.doing ?? "change") !== "change";

  const show = () => {
    const all = known === null ? null : [...known.entries()];
    const free = plan === undefined ? null : isFree(plan);
    followed = {
      copies:
        all?.flatMap(([place, one]) =>
          shownCopy(one, acting.get(place)?.doing, free).map((view) =>
            one.isUnprepared && view.state === "on"
              ? { ...view, state: "failed" as const, step: "failed" as const }
              : view,
          ),
        ) ?? null,
      unnamed: (all ?? []).flatMap(([, { copy }]) =>
        copy.kind === "project" && copy.repository === null ? [copy] : [],
      ),
      opened: new Set(
        (all ?? []).flatMap(([place, { hasOpened }]) =>
          hasOpened && !isAway(place) ? [place] : [],
        ),
      ),
      ...{ busy: new Set(acting.keys()), pro: free === false, plan, adding, problem, canAsk },
    };
    for (const listener of listeners) listener();
  };

  const askIn = (ms: number) => {
    clearTimeout(next);
    next = setTimeout(() => void ask(), ms);
  };

  const heed = (said: WebProblem) => {
    if (problem?.kind === "closed" && said.kind !== "closed" && said.kind !== "login") return;
    failures += 1;
    const isLonger = said.kind === "limit" && problem?.kind === "limit";
    problem = said;
    const wait = waitAfter(said, failures, Math.random());
    const until = Date.now() + (wait ?? 0);
    heldUntil = isLonger ? Math.max(heldUntil, until) : until;
    if (wait === null || shown.signal.aborted) clearTimeout(next);
    else askIn(heldUntil - Date.now());
  };

  const heedAll = (reply: WebReply<unknown>): boolean => {
    if (reply.ok || reply.problem.kind === "refused" || reply.problem.kind === "failed") {
      return false;
    }
    heed(reply.problem);
    show();
    return true;
  };

  const read = async (
    place: string,
    { copy: { id, session }, report, problem: lastProblem, readAt }: Known,
    signal: AbortSignal,
  ) => {
    const waits = place === front && readAt > 0 && lastProblem === null;
    const since = waits ? (report?.stamp ?? null) : null;
    const reply = await api.report(id, session, since, signal);
    const one = known?.get(place);
    if (signal.aborted || heedAll(reply)) return;
    if (known === null || one?.copy.session !== session || one.copy.state !== "on") return;
    const isAsleep =
      !reply.ok && reply.problem.kind === "refused" && reply.problem.code === "asleep";
    if (isAsleep) askIn(frontAgainMs);
    const now = Date.now();
    if (!reply.ok && reply.problem.kind === "refused" && reply.problem.code === "changed") {
      known = new Map(known).set(place, { ...one, report: null, quietAt: null, readAt: now });
      void askAnew();
      return;
    }
    const { quiet, changedAt } = one.copy;
    const heard = reply.ok
      ? {
          ...{ report: reply.value, problem: null, isUnprepared: false },
          hasOpened: one.hasOpened || reply.value.step === "ready",
          quietAt: quietAt(quiet, changedAt, reply.value, now),
        }
      : isMissed(reply.problem)
        ? { problem: unreadSentence(reply.problem) }
        : {
            ...{ report: null, problem: unreadSentence(reply.problem), quietAt: null },
            isUnprepared: reply.problem.kind === "refused" && reply.problem.code === "unprepared",
          };
    known = new Map(known).set(place, { ...one, ...heard, readAt: now });
    show();
  };

  const startReading = (place: string) => {
    const one = known?.get(place);
    if (one?.copy.state !== "on" || acting.has(place) || reading.has(place)) return;
    if (shown.signal.aborted || problem !== null) return;
    const stop = new AbortController();
    const signal = AbortSignal.any([shown.signal, stop.signal]);
    const begun = Date.now();
    const done = read(place, one, signal).finally(() => {
      if (reading.get(place)?.stop !== stop) return;
      reading.delete(place);
      if (place !== front) return;
      const now = known?.get(place);
      const isRead = now?.report !== null && now?.problem === null;
      frontFailures = isRead ? 0 : frontFailures + 1;
      const pauseMs = Date.now() - begun < quickMs ? frontQuickMs : frontPauseMs;
      const againMs = Math.min(frontAgainMs * 2 ** (frontFailures - 1), frontLongestMs);
      frontNext = setTimeout(followFront, isRead ? pauseMs : againMs);
    });
    reading.set(place, { stop, done });
  };

  const stopReading = (place: string) => {
    reading.get(place)?.stop.abort();
    reading.delete(place);
  };

  const followFront = () => {
    clearTimeout(frontNext);
    if (front !== null) startReading(front);
  };

  const readDue = () => {
    const due = Date.now() - reportEveryMs;
    for (const [place, { readAt }] of known ?? []) if (readAt <= due) startReading(place);
    followFront();
  };

  const readBase = async (): Promise<WebReply<WebBase>> => {
    const reply = await api.base(shown.signal);
    if (reply.ok) {
      plan = reply.value.plan;
      show();
    }
    return reply;
  };

  const readPlan = async () => {
    if (planning) return;
    planning = true;
    const { signal } = shown;
    const reply = await readBase();
    planning = false;
    if (!signal.aborted) heedAll(reply);
  };

  const take = (copies: readonly WebCopy[], ended: ReadonlyMap<string, Doing>) => {
    for (const place of ended.keys()) acting.delete(place);
    known = new Map(
      copies.map((copy) => {
        const place = placeOf(copy);
        const before = known?.get(place);
        const isSame = before?.copy.session === copy.session && copy.state === "on";
        const did = ended.get(place);
        if (isSame && did === undefined) return [place, { ...before, copy }] as const;
        if (isSame && did === "change") return [place, { ...before, copy, readAt: 0 }] as const;
        const unread = { report: null, problem: null, isNew: false, quietAt: null, readAt: 0 };
        const unknown = { ...unread, isUnprepared: false };
        return [place, { ...unknown, copy, hasOpened: isSame && before.hasOpened }] as const;
      }),
    );
    const isMoving = copies.some(({ state }) => state === "waking" || state === "stopping");
    moves = isMoving ? moves + 1 : 0;
  };

  const ask = async (): Promise<void> => {
    if (asking !== undefined) return;
    clearTimeout(next);
    const mine = new AbortController();
    asking = mine;
    const ended = new Map(
      [...acting].flatMap(([place, { doing, hasEnded }]) => (hasEnded ? [[place, doing]] : [])),
    );
    const reply = await api.list(mine.signal);
    if (asking !== mine) return;
    asking = undefined;
    if (!reply.ok) {
      const held = heldUntil - Date.now();
      if (problem?.kind === "limit" && held > 0) askIn(held);
      else heed(reply.problem);
      show();
      return;
    }
    take(reply.value, ended);
    const held = heldUntil - Date.now();
    if (held > 0) {
      askIn(held);
      show();
      return;
    }
    failures = 0;
    heldUntil = 0;
    problem = null;
    askIn(moves === 0 ? listEveryMs : Math.min(firstRetryMs * 2 ** moves, listEveryMs));
    readDue();
    if (plan === undefined) void readPlan();
    show();
  };

  const placeNamed = (name: string): string | undefined =>
    [...(known ?? [])].find(([, { copy }]) =>
      name === deckId
        ? copy.kind === "deck"
        : copy.repository?.toLowerCase() === name.toLowerCase(),
    )?.[0];

  const askAnew = async (): Promise<void> => {
    const isShut = problem?.kind === "login" || problem?.kind === "closed";
    if (shown.signal.aborted || isShut || heldUntil > Date.now()) return;
    asking?.abort();
    asking = undefined;
    await ask();
  };

  const perform = async (place: string, plan: (one: Known) => Planned | string): Answer => {
    const one = known?.get(place);
    if (one === undefined) return refused("not-found", "That copy is gone.");
    if (acting.has(place)) return refused("limit", "Satellite is still working on that copy.");
    const held = heldUntil - Date.now();
    if (held > 0 && problem?.kind === "limit") return refused("limit", pauseSentence(held));
    const planned = plan(one);
    if (typeof planned === "string") return refused("refused", planned);
    const mine: Acting = { doing: planned.doing, hasEnded: false };
    acting.set(place, mine);
    stopReading(place);
    show();
    const reply = await api.act(planned.call);
    mine.hasEnded = true;
    if (heedAll(reply)) {
      acting.delete(place);
      show();
    } else {
      await askAnew();
    }
    if (!reply.ok && acting.get(place) === mine) {
      acting.delete(place);
      const now = known?.get(place);
      if (known !== null && now !== undefined) {
        known = new Map(known).set(place, { ...now, readAt: 0 });
      }
      show();
    }
    if (!reply.ok || mine.doing === "change") await reading.get(place)?.done;
    return resultOf(reply);
  };

  const inside =
    (
      run: CopyRun,
      callIn: (seen: { copy: string; state: "on"; session: string; madeAt: number }) => WebActCall,
    ) =>
    ({ copy, report }: Known): Planned | string => {
      const { id, kind, state, session, madeAt } = copy;
      if (kind === "deck") return cantDo;
      if (isOtherRun(copy, run)) return movedOn;
      if (state !== "on" || report?.step !== "ready") return "That copy isn't on. Wake it first.";
      return { doing: "change", call: callIn({ copy: id, state, session, madeAt }) };
    };

  const save = async (place: string, plan: (one: Known) => Planned | string): SaveAnswer => {
    const begun = Date.now();
    const before = known?.get(place)?.report;
    const answer = await perform(place, plan);
    if (!answer.ok) return answer;
    const now = known?.get(place);
    const isRead =
      now !== undefined && now.report !== null && now.report !== before && now.readAt >= begun;
    return { ok: true, value: isRead ? {} : { unread: true } };
  };

  const running = (place: string, isSigningIn = false): RunningCopy | null => {
    const one = known?.get(place);
    if (one?.copy.state !== "on" || !(one.hasOpened || isSigningIn)) return null;
    const { id, session } = one.copy;
    const sessions = one.report?.sessions ?? [];
    return { id, session, isBusy: isAway(place), sessions };
  };

  return {
    read: (): Followed => followed,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    act: (request: ActRequest): Answer =>
      perform(request.copy, ({ copy }) => {
        if (copy.changedAt !== request.since) return movedOn;
        const call = callOf(copy, request);
        return call === undefined ? cantDo : { doing: request.act, call };
      }),
    tune: ({ copy: place, run, ...asked }: BridgeRequest<"cloud.tune">): Answer =>
      perform(place, ({ copy }) => {
        const { id, state, session, madeAt, keep } = copy;
        if (!fitsAct("tune", state) || isOtherRun(copy, run)) return movedOn;
        const wakes = state === "asleep" && keep !== (asked.keep ?? keep);
        const call = { call: "tune", copy: id, state, session, madeAt, ...asked } as const;
        return { doing: wakes ? "keep" : "change", call };
      }),
    setUp: ({ copy, run, ...asked }: BridgeRequest<"cloud.setup">): SaveAnswer =>
      save(
        copy,
        inside(run, (seen) => ({ call: "setup", ...seen, ...asked })),
      ),
    keepVariables: ({ copy, run, ...asked }: BridgeRequest<"cloud.variables">): SaveAnswer =>
      save(
        copy,
        inside(run, (seen) => ({ call: "variables", ...seen, ...asked })),
      ),
    base: async (): Promise<BridgeResult<WebBase>> => {
      const reply = await readBase();
      if (reply.ok) return reply;
      heedAll(reply);
      return problemResult(reply.problem);
    },
    add: async (asked: WebAddCall): Promise<BridgeResult<{ id: string }>> => {
      if (adding?.problem === null) {
        return refused("limit", "Satellite is still making another copy. Try again soon.");
      }
      const held = heldUntil - Date.now();
      if (held > 0 && problem?.kind === "limit") return refused("limit", pauseSentence(held));
      const name = asked.call === "add" ? asked.repository : deckId;
      adding = { name, problem: null, isUnsure: false };
      show();
      const reply = await api.add(asked);
      if (reply.ok) {
        adding = null;
        const id = placeOf(reply.value);
        const one = {
          ...{ copy: reply.value, report: null, problem: null, isNew: false, quietAt: null },
          ...{ hasOpened: false, readAt: 0, isUnprepared: false },
        };
        known = new Map(known).set(id, one);
        show();
        void askAnew();
        return { ok: true, value: { id } };
      }
      if (!heedAll(reply)) await askAnew();
      const isLost = reply.problem.kind === "failed";
      const found = isLost ? placeNamed(name) : undefined;
      const foundCopy = found === undefined ? undefined : known?.get(found)?.copy;
      if (foundCopy !== undefined && name === deckId && !isWithin(foundCopy.network, newNetwork)) {
        adding = { name, problem: widerDeck, isUnsure: false };
        show();
        return refused("refused", widerDeck);
      }
      if (found !== undefined) {
        adding = null;
        show();
        return { ok: true, value: { id: found } };
      }
      if (isLost && problem === null && !shown.signal.aborted) askIn(frontAgainMs);
      const said = `${problemSentence(reply.problem)}${isLost ? lost : ""}`;
      const isUnsure =
        isLost || (reply.problem.kind === "refused" && reply.problem.code === "unconfirmed");
      adding = { name, problem: said, isUnsure };
      show();
      return refused(reply.problem.kind === "limit" ? "limit" : "failed", said);
    },
    running,
    end: async (place: string, id: string): Answer => {
      const copy = running(place);
      if (copy === null) return refused("refused", "That copy isn't on.");
      if (copy.isBusy) return refused("limit", "Satellite is still working on that copy.");
      return resultOf(await api.tell({ call: "close", copy: copy.id, session: copy.session, id }));
    },
    whileShown: (): AbortSignal => shown.signal,
    heard: (reply: WebReply<unknown>) => {
      const isPause = !reply.ok && reply.problem.kind === "limit" && problem?.kind === "limit";
      if (problem === null || isPause) heedAll(reply);
    },
    lookAgain: () => void askAnew(),
    online: () => {
      if (problem?.kind === "failed") {
        failures = 0;
        heldUntil = 0;
      }
      if (front !== null) stopReading(front);
      void askAnew();
    },
    follow: (place: string | null) => {
      if (place === front) return;
      if (front !== null) stopReading(front);
      front = place;
      frontFailures = 0;
      followFront();
    },
    again: () => {
      if (!canAsk) return;
      canAsk = false;
      show();
      setTimeout(() => {
        canAsk = true;
        show();
      }, pressEveryMs);
      void ask();
    },
    seen: (visible: boolean) => {
      clearTimeout(hiding);
      if (!visible) {
        hiding = setTimeout(() => {
          clearTimeout(next);
          clearTimeout(frontNext);
          asking?.abort();
          asking = undefined;
          shown.abort();
          reading.clear();
        }, hiddenMs);
        return;
      }
      if (shown.signal.aborted) shown = new AbortController();
      if (problem?.kind !== "closed") askIn(Math.max(0, heldUntil - Date.now()));
    },
  };
}
