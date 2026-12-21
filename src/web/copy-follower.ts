import { isFree, movedOn } from "../cloud/act-rules.ts";
import { deckId, minuteMs } from "../cloud/cloud-copy.ts";
import { quietAt } from "../cloud/copy-quiet.ts";
import { isWithin, newNetwork, widerDeck } from "../cloud/network.ts";
import { placeOf, shownCopy, type ViewedCopy } from "../cloud/copy-view.ts";
import type { WebBase, WebCopy } from "../cloud/web-calls.ts";
import type {
  BridgeErrorCode,
  BridgeRequest,
  BridgeResult,
  CloudAct,
  CloudCopyView,
} from "../shared/bridge-contract.ts";
import type { WebActCall, WebAddCall, WebApi, WebProblem, WebReply } from "./web-api-client.ts";

export interface Followed {
  readonly copies: readonly CloudCopyView[] | null;
  readonly unnamed: readonly WebCopy[];
  readonly busy: ReadonlySet<string>;
  readonly opened: ReadonlySet<string>;
  readonly pro: boolean;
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
  readonly act: CloudAct;
  hasEnded: boolean;
}
interface Reading {
  readonly stop: AbortController;
  readonly done: Promise<void>;
}
type ActRequest = BridgeRequest<"cloud.act">;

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
const lost = " The copy may still be made, and this page opens it once it shows.";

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
  return problemResult(reply.problem);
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
  { id, kind, state, session }: WebCopy,
  { act, unpushed, size, madeAt }: ActRequest,
): WebActCall | undefined {
  const seen = { copy: id, state, session, madeAt };
  switch (act) {
    case "resize":
      return size === null ? undefined : { call: act, ...seen, size };
    case "remove":
      return { call: act, ...seen, unpushed };
    case "retry":
      return kind === "deck" ? undefined : { call: act, ...seen };
    case "stop":
    case "wake":
    case "restart":
      return { call: act, ...seen };
  }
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
    ...{ adding, problem, canAsk },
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

  const show = () => {
    const all = known === null ? null : [...known.entries()];
    const free = plan === undefined ? null : isFree(plan);
    followed = {
      copies:
        all?.flatMap(([place, one]) =>
          shownCopy(one, acting.get(place)?.act, free).map((view) =>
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
          hasOpened && !acting.has(place) ? [place] : [],
        ),
      ),
      ...{ busy: new Set(acting.keys()), pro: free === false, adding, problem, canAsk },
    };
    for (const listener of listeners) listener();
  };

  const askIn = (ms: number) => {
    clearTimeout(next);
    next = setTimeout(() => void ask(), ms);
  };

  const heed = (said: WebProblem) => {
    failures += 1;
    problem = said;
    const wait = waitAfter(said, failures, Math.random());
    heldUntil = Date.now() + (wait ?? 0);
    if (wait === null || shown.signal.aborted) clearTimeout(next);
    else askIn(wait);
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
    { copy: { id, session }, report }: Known,
    signal: AbortSignal,
  ) => {
    const since = place === front ? (report?.stamp ?? null) : null;
    const reply = await api.report(id, session, since, signal);
    const one = known?.get(place);
    if (signal.aborted || heedAll(reply)) return;
    if (known === null || one?.copy.session !== session || one.copy.state !== "on") return;
    const isAsleep =
      !reply.ok && reply.problem.kind === "refused" && reply.problem.code === "asleep";
    if (isAsleep) askIn(frontAgainMs);
    const now = Date.now();
    if (!reply.ok && reply.problem.kind === "refused" && reply.problem.code === "changed") {
      known = new Map(known).set(place, { ...one, readAt: now });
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
      const isRead = known?.get(place)?.report !== null;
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

  const take = (copies: readonly WebCopy[], ended: readonly string[]) => {
    for (const place of ended) acting.delete(place);
    known = new Map(
      copies.map((copy) => {
        const place = placeOf(copy);
        const before = known?.get(place);
        const isSame = before?.copy.session === copy.session && copy.state === "on";
        if (isSame && !ended.includes(place)) return [place, { ...before, copy }] as const;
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
    const ended = [...acting].flatMap(([place, { hasEnded }]) => (hasEnded ? [place] : []));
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

  const running = (place: string, isSigningIn = false): RunningCopy | null => {
    const one = known?.get(place);
    if (one?.copy.state !== "on" || !(one.hasOpened || isSigningIn)) return null;
    const { id, session } = one.copy;
    const sessions = one.report?.sessions ?? [];
    return { id, session, isBusy: acting.has(place), sessions };
  };

  return {
    read: (): Followed => followed,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    act: async (request: ActRequest): Promise<BridgeResult<Record<string, never>>> => {
      const { copy: place, act, since } = request;
      const one = known?.get(place);
      if (one === undefined) return refused("not-found", "That copy is gone.");
      if (acting.has(place)) {
        return refused("limit", "Satellite is still working on that copy.");
      }
      const held = heldUntil - Date.now();
      if (held > 0 && problem?.kind === "limit") return refused("limit", pauseSentence(held));
      if (one.copy.changedAt !== since) return refused("refused", movedOn);
      const call = callOf(one.copy, request);
      if (call === undefined) return refused("refused", "That copy can't do that.");
      const mine: Acting = { act, hasEnded: false };
      acting.set(place, mine);
      stopReading(place);
      show();
      const reply = await api.act(call);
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
      if (!reply.ok) await reading.get(place)?.done;
      return resultOf(reply);
    },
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
    end: async (place: string, id: string): Promise<BridgeResult<Record<string, never>>> => {
      const copy = running(place);
      if (copy === null) return refused("refused", "That copy isn't on.");
      if (copy.isBusy) return refused("limit", "Satellite is still working on that copy.");
      return resultOf(await api.tell({ call: "close", copy: copy.id, session: copy.session, id }));
    },
    lookAgain: () => void askAnew(),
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
