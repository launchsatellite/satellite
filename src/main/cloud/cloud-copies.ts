import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { z } from "zod";
import {
  CloudRefusal,
  CloudTrouble,
  createCloudClient,
  type CloudClient,
  type CloudSend,
  type CopyTuning,
} from "../../cloud/cloud-client.ts";
import {
  copyName,
  minuteMs,
  unknownWork,
  type CloudCopy,
  type CopyRef,
} from "../../cloud/cloud-copy.ts";
import {
  ActRefusal,
  fitsAct,
  freshCopy,
  movedOn,
  removeCopy,
  savedEnd,
  sleepCopy,
  stopCopy,
  tuneCopy,
  wakeCopy,
} from "../../cloud/copy-acts.ts";
import { askCopy, CopyRefusal } from "../../cloud/copy-ask.ts";
import { leaseMs, quietAt, readReport } from "../../cloud/copy-renewal.ts";
import {
  type AskedChannel,
  kitArguments,
  type CopyReport,
  type HeardKey,
  type kitCalls,
  type SessionOpen,
} from "../../cloud/kit-calls.ts";
import { callKit, kitPath, uploadKit, type Kit } from "../../cloud/kit-upload.ts";
import { unpushedIn, type ReadCopy } from "../../cloud/unpushed-work.ts";
import type {
  BridgeRequest,
  CloudAct,
  CloudCopyView,
  CloudSize,
  CloudTeam,
  CloudView,
  SessionStatus,
  WorkspaceRef,
} from "../../shared/bridge-contract.ts";
import { filesGoneAt, hasFilesGone, type CopyVariable } from "../../shared/cloud-choices.ts";
import { deckCopyId, deckId, deckName, isDeckCopy } from "../../shared/deck.ts";
import { needsYou } from "../../shared/needs-you.ts";
import { BridgeFailure } from "../bridge/registry.ts";
import { createReadQueue } from "../changes/read-queue.ts";
import type { NoticeSubject } from "../inbox/notice-text.ts";
import type { Needing } from "../inbox/notices.ts";
import { cloudProblem } from "./cloud-problem.ts";
import { findProject } from "./cloud-project.ts";
import type { Vercel } from "./vercel-command.ts";

type Team = Pick<CloudTeam, "id" | "plan">;
type AskedProject = BridgeRequest<"cloud.add">;
type Asked = Omit<AskedProject, "repository"> & { readonly repository: string | null };
type Doing = CloudAct | "keep" | "change";
interface Making {
  readonly asked: Asked;
  readonly problem: string | null;
}
interface ActDetails {
  readonly unpushed: string;
  readonly size: CloudSize | null;
  readonly madeAt: number;
}
interface Known extends ReadCopy {
  readonly isNew: boolean;
  quietAt: number | null;
  client: CloudClient | null;
  readonly inSlot: ReturnType<typeof createReadQueue>;
  finding: AbortController;
}

const readMs = 70_000;
const readSlots = 4;
const readsWaiting = 16;
const queueFull = "Satellite is reading a lot in that copy at once. It tries again in a moment.";
const listEveryMs = 60_000;
const againMs = 10_000;
const pauseMs = 1000;
const prepareMs = 30_000;
const undoMs = 40_000;
const lateMs = 4000;
const hobbyLimitMs = 45 * minuteMs;
const proLimitMs = 24 * 60 * minuteMs;
const sameMs = 5000;
const goneStatus = 404;
const asleepStatus = 410;
const troubles = { gone: "not-found", changed: "refused", unconfirmed: "failed" } as const;
const base = { kind: "base", id: "base" } as const;
const deck = { kind: "deck", id: "deck" } as const;
const deckChoices: Asked = {
  repository: null,
  agent: "claude",
  size: 2,
  quiet: "30m",
  setup: "",
};
const deckCall = { copy: deck.id, repository: null, setup: "" } as const;
const hasDeck = "The Deck already has a cloud copy.";

function placeOf({ kind, id }: CopyRef): string {
  return kind === "deck" ? deckCopyId : id;
}

function refOf(place: string): CopyRef {
  return isDeckCopy(place) ? deck : { kind: "project", id: place };
}

function refused(error: unknown, status: number): boolean {
  return error instanceof CloudRefusal && error.status === status;
}

function isFree(plan: CloudTeam["plan"]): boolean {
  return plan !== "pro" && plan !== "enterprise";
}

function shownMaking(id: string, { asked, problem }: Making): CloudCopyView {
  const { repository, agent, size, quiet } = asked;
  const state = problem === null ? "making" : "failed";
  const nothing = {
    working: false,
    unpushed: "",
    since: 0,
    workspaces: [],
    agents: [],
    sessions: [],
  };
  const never = {
    ...{ sleepsAt: null, stopsAt: null, deletedAt: null, keep: false, setup: null },
    ...{ variables: null, github: null, network: { kind: "listed", hosts: [] } as const },
    confined: true,
  };
  return {
    id,
    repository,
    agent,
    size,
    quiet,
    state,
    madeAt: null,
    step: "start",
    problem,
    ...nothing,
    ...never,
  };
}

function problemOf(report: CopyReport | null): string | null {
  if (report === null) return null;
  const said = report.problem === "" ? null : report.problem;
  if (report.step === "failed") return said ?? "This copy couldn't clone its repository.";
  if (report.setup === "failed") {
    return "The setup command failed. The copy is ready without what it should have set up.";
  }
  return said;
}

const needsPro = "That size or quiet time needs Vercel's Pro plan.";
const unreached = "Satellite couldn't reach that session. It may still run in the copy.";

const actStates = {
  stop: "stopping",
  restart: "waking",
  resize: "waking",
  wake: "waking",
  remove: "removing",
  retry: "making",
  keep: "waking",
} as const;

function movingState(
  doing: Doing | undefined,
  state: CloudCopyView["state"],
): CloudCopyView["state"] | undefined {
  if (doing === undefined || doing === "change") return undefined;
  return doing === "resize" && state === "asleep" ? undefined : actStates[doing];
}

function heldIn(report: CopyReport | null): Pick<CloudCopyView, "setup" | "variables" | "github"> {
  if (report === null) return { setup: null, variables: null, github: null };
  const { setup: state, setupCommand: command, variables, github } = report;
  return { setup: command === null ? null : { command, state }, variables, github };
}

function limitsOf({ copy, problem, quietAt: at }: Known, free: boolean) {
  if (copy.state !== "on" || copy.changedAt === 0) return { sleepsAt: null, stopsAt: null };
  const stopsAt = copy.changedAt + (free ? hobbyLimitMs : proLimitMs);
  const isSure = !free && at !== null && problem === null;
  return { stopsAt, sleepsAt: isSure ? Math.min(at, stopsAt) : stopsAt };
}

function newReads(): Pick<Known, "inSlot" | "finding"> {
  return {
    inSlot: createReadQueue(readSlots, readsWaiting, queueFull),
    finding: new AbortController(),
  };
}

function shownCopy(one: Known, doing: Doing | undefined, free: boolean): CloudCopyView[] {
  const { copy, report, problem, isNew } = one;
  const { agent, size, quiet, state, keep, network, confined, deletedAt } = copy;
  const id = placeOf(copy);
  const repository = copy.kind === "deck" ? null : copy.repository;
  if (copy.kind !== "deck" && repository === null) return [];
  const step = report?.step ?? (isNew ? "start" : null);
  const making = state === "on" && step !== null && step !== "ready";
  const moving = movingState(doing, state);
  return [
    {
      ...{ id, repository, agent, size, quiet, keep, network, confined, deletedAt },
      madeAt: copy.madeAt,
      ...heldIn(report),
      state: moving ?? (making ? (step === "failed" ? "failed" : "making") : state),
      working: report?.sessions.some(({ status }) => status === "working") ?? false,
      unpushed: unpushedIn(one),
      since: copy.changedAt,
      ...(moving === undefined ? limitsOf(one, free) : { sleepsAt: null, stopsAt: null }),
      workspaces: report?.workspaces ?? [],
      agents: report?.agents ?? [],
      sessions: report?.sessions.filter(({ program }) => program !== "github") ?? [],
      step,
      problem: problem ?? problemOf(report),
    },
  ];
}

function listsPlace({ copy, report }: Known, workspace: string): boolean {
  if (workspace === "main") return true;
  return copy.kind !== "deck" && report?.workspaces.some(({ key }) => key === workspace) === true;
}

export interface CopyNeeding extends Omit<Needing, "owner"> {
  readonly session: string;
  readonly since: number;
}

export function createCloudCopies(vercel: Vercel, kit: () => Promise<Kit>, changed: () => void) {
  let team: Team | null = null;
  let following = new AbortController();
  let read = false;
  let problem: string | null = null;
  const making = new Map<string, Making>();
  const known = new Map<string, Known>();
  const watched = new Set<Known>();
  const unwanted = new Set<string>();
  const jobs = new Set<Promise<void>>();
  const acting = new Map<string, Doing>();
  const dismissed = new Map<string, number>();
  const ends = new Map<string, number | null>();
  let looks = 0;

  const clientOf = async (id: string, signal: AbortSignal): Promise<CloudClient | undefined> => {
    const sender = vercel.sender(id);
    const send: CloudSend = (request) => {
      const signals = request.signal === undefined ? [signal] : [signal, request.signal];
      return sender({ ...request, signal: AbortSignal.any(signals) });
    };
    const project = await findProject(send);
    const undoSend: CloudSend = (request) =>
      sender({ ...request, signal: AbortSignal.timeout(undoMs) });
    return project === undefined ? undefined : createCloudClient(send, project.id, undoSend);
  };

  const watch = async (client: CloudClient, one: Known, signal: AbortSignal): Promise<void> => {
    const { session } = one.copy;
    if (watched.has(one)) return;
    watched.add(one);
    one.client = client;
    const isCurrent = () => !signal.aborted && known.get(placeOf(one.copy)) === one;
    let uploaded = false;
    let prepared = false;
    try {
      while (isCurrent()) {
        try {
          const next = await readReport(client, session, one.report?.stamp);
          if (!uploaded && next.version !== (await kit()).version) {
            uploaded = true;
            await uploadKit(client, session, await kit());
            continue;
          }
          if (!isCurrent()) return;
          const { quiet, changedAt } = one.copy;
          const at = quietAt(quiet, changedAt, next, Date.now());
          const moved =
            at === null || one.quietAt === null
              ? at !== one.quietAt
              : Math.abs(at - one.quietAt) > sameMs;
          if (moved || next.stamp !== one.report?.stamp || one.problem !== null) {
            one.quietAt = at;
            one.report = next;
            one.problem = null;
            changed();
          }
          await delay(pauseMs, undefined, { signal });
        } catch (error) {
          if (!isCurrent()) return;
          if (refused(error, asleepStatus) || refused(error, goneStatus)) return;
          if (!uploaded) {
            uploaded = true;
            await uploadKit(client, session, await kit()).catch(() => undefined);
            continue;
          }
          const { kind, network } = one.copy;
          if (!prepared && kind === "deck" && one.report === null && network.kind === "listed") {
            prepared = true;
            await callKit(client, session, "prepare", deckCall, prepareMs).catch(() => undefined);
            continue;
          }
          one.problem = cloudProblem(error);
          changed();
          await delay(againMs, undefined, { signal });
        }
      }
    } catch (error) {
      if (!signal.aborted) console.error("Satellite stopped following a cloud copy", error);
    } finally {
      watched.delete(one);
    }
  };

  const asSaved = async (client: CloudClient, copy: CloudCopy): Promise<CloudCopy> => {
    const { saved, state } = copy;
    if (state !== "asleep" && state !== "failed") return copy;
    let end = saved === null ? undefined : ends.get(saved);
    if (saved !== null && end === undefined) {
      end = await savedEnd(client, copy).catch(() => undefined);
      if (end !== undefined) ends.set(saved, end);
    }
    return { ...copy, keep: end === null, deletedAt: end ?? null };
  };

  const look = async (client: CloudClient, signal: AbortSignal): Promise<void> => {
    looks += 1;
    const mine = looks;
    const isLatest = () => !signal.aborted && mine === looks;
    const earlier = [...known.keys()];
    const listed = (await client.list(signal)).filter(({ kind }) => kind !== "base");
    const found = await Promise.all(listed.map((copy) => asSaved(client, copy)));
    if (!isLatest()) return;
    for (const id of earlier) if (!found.some((copy) => placeOf(copy) === id)) known.delete(id);
    for (const copy of found) {
      const id = placeOf(copy);
      if (unwanted.has(id)) {
        await client.remove(copy, copy.madeAt).catch(() => undefined);
        if (!isLatest()) return;
        continue;
      }
      if (making.get(id)?.problem === null) continue;
      making.delete(id);
      const before = known.get(id);
      const same = before?.copy.session === copy.session && copy.state === "on";
      const one = same
        ? before
        : {
            copy,
            report: null,
            problem: null,
            isNew: false,
            quietAt: null,
            client: null,
            ...newReads(),
          };
      one.copy = copy;
      known.set(id, one);
      if (copy.state === "on") void watch(client, one, signal);
    }
    read = true;
    problem = null;
    changed();
  };

  const lookAgain = async (of: Team, signal: AbortSignal): Promise<void> => {
    try {
      const client = await clientOf(of.id, signal);
      if (client !== undefined) await look(client, signal);
      else if (!signal.aborted) {
        known.clear();
        read = true;
        changed();
      }
    } catch (error) {
      if (signal.aborted) return;
      problem = cloudProblem(error);
      changed();
    }
  };

  const keepLooking = async (of: Team, signal: AbortSignal): Promise<void> => {
    while (!signal.aborted) {
      await lookAgain(of, signal);
      await delay(listEveryMs, undefined, { signal }).catch(() => undefined);
    }
  };

  const undo = async (of: Team, ref: CopyRef, madeAt: number | null): Promise<void> => {
    const signal = AbortSignal.timeout(undoMs);
    const client = await clientOf(of.id, signal);
    const remove = async (): Promise<boolean> => {
      try {
        await client?.remove(ref, madeAt);
        return true;
      } catch (error) {
        if (refused(error, goneStatus)) return false;
        throw error;
      }
    };
    if (await remove()) return;
    await delay(lateMs, undefined, { signal });
    await remove();
  };

  const make = async (
    of: Team,
    id: string,
    entry: Making,
    region: string,
    signal: AbortSignal,
  ): Promise<void> => {
    const { asked } = entry;
    const { repository, agent, size, quiet, setup } = asked;
    const ref = refOf(id);
    const forDeck = ref.kind === "deck";
    let owed: number | null | undefined;
    let made = false;
    try {
      const client = await clientOf(of.id, signal);
      if (client === undefined) {
        throw new BridgeFailure("not-found", "The base sandbox is gone. Set it up again.");
      }
      const script = await kit();
      if (forDeck && (await client.list(signal)).some(({ kind }) => kind === "deck")) {
        throw new BridgeFailure("refused", hasDeck);
      }
      owed = forDeck ? undefined : null;
      const choices = forDeck
        ? { keep: true, unpushed: "" }
        : { keep: false, unpushed: unknownWork };
      const machine = {
        ...{ size, region, limitMs: isFree(of.plan) ? hobbyLimitMs : leaseMs },
        network: { kind: "listed", hosts: [] },
      } as const;
      const forked = client.fork(base, ref, { repository, agent, quiet, ...choices }, machine);
      const copy = await forked.catch((error: unknown) => {
        if (error instanceof CloudTrouble) owed = error.undone ? undefined : error.madeAt;
        throw error;
      });
      owed = copy.madeAt;
      await uploadKit(client, copy.session, script);
      const call = { copy: ref.id, repository, setup };
      const { exitCode } = await callKit(client, copy.session, "prepare", call, prepareMs);
      if (exitCode !== 0)
        throw new BridgeFailure("failed", "The new copy didn't start. Try again.");
      signal.throwIfAborted();
      made = true;
      if (making.get(id) === entry) making.delete(id);
      const on = { ...copy, state: "on" } as const;
      const one: Known = {
        copy: on,
        report: null,
        problem: null,
        isNew: true,
        quietAt: null,
        client: null,
        ...newReads(),
      };
      known.set(id, one);
      changed();
      void watch(client, one, signal);
    } catch (error) {
      if (made) return;
      const said = signal.aborted ? "" : cloudProblem(error);
      if (owed !== undefined && !forDeck) unwanted.add(id);
      const left =
        owed === undefined
          ? ""
          : await undo(of, ref, owed).then(
              () => "",
              () => " A part of it may be left in satellite-cloud on vercel.com.",
            );
      if (making.get(id) !== entry) return;
      if (signal.aborted) making.delete(id);
      else making.set(id, { asked, problem: `${said.slice(0, 200)}${left}` });
      changed();
      if (forDeck && !signal.aborted) await lookAgain(of, signal);
    }
  };

  const retry = async (client: CloudClient, { copy }: Known): Promise<void> => {
    const call = { copy: copy.id, repository: copy.repository, setup: null };
    const { exitCode } = await callKit(client, copy.session, "prepare", call, prepareMs);
    if (exitCode !== 0) throw new BridgeFailure("failed", "The copy didn't try again.");
  };

  const reach = async (of: Team, limit: AbortSignal): Promise<CloudClient> => {
    const found = await clientOf(of.id, limit);
    if (found === undefined) throw new BridgeFailure("not-found", "That copy is gone.");
    return found;
  };

  const perform = async (
    of: Team,
    one: Known,
    act: CloudAct,
    { unpushed, size, madeAt }: ActDetails,
    signal: AbortSignal,
  ) => {
    const client = await reach(of, act === "wake" ? AbortSignal.timeout(undoMs) : signal);
    const toldGone = hasFilesGone(one.copy);
    const fresh = await freshCopy(client, { ...one.copy, madeAt }, act === "remove", signal);
    const isSame = fresh.session === one.copy.session;
    const current = isSame ? one : { ...one, report: null, problem: null };
    current.copy = fresh;
    if (act === "stop") await stopCopy(client, current, cloudProblem);
    else if (act === "restart") {
      const asleep = await sleepCopy(client, current, cloudProblem, signal);
      await wakeCopy(await reach(of, AbortSignal.timeout(undoMs)), asleep, signal, client);
    } else if (act === "resize") {
      if (size === null) throw new BridgeFailure("refused", "Choose a size first.");
      const isOn = fresh.state === "on";
      const asleep = isOn ? await sleepCopy(client, current, cloudProblem, signal) : fresh;
      const sized = await client.resize(asleep, size);
      if (isOn) await wakeCopy(await reach(of, AbortSignal.timeout(undoMs)), sized, signal, client);
    } else if (act === "wake") await wakeCopy(client, fresh, signal);
    else if (act === "retry") await retry(client, current);
    else {
      if (toldGone && (await savedEnd(client, fresh).catch(() => undefined)) !== filesGoneAt) {
        throw new ActRefusal("changed", movedOn);
      }
      await removeCopy(client, current, unpushed, cloudProblem, signal);
      known.delete(placeOf(fresh));
    }
  };

  const alone = async (
    id: string,
    plan: (one: Known, of: Team) => Doing,
    work: (of: Team, one: Known, signal: AbortSignal) => Promise<void>,
  ): Promise<void> => {
    const of = team;
    const one = known.get(id);
    if (of === null || one === undefined) {
      throw new BridgeFailure("not-found", "That cloud copy isn't on this team.");
    }
    if (acting.has(id)) {
      throw new BridgeFailure("limit", "Satellite is still working on that copy.");
    }
    acting.set(id, plan(one, of));
    changed();
    const { signal } = following;
    const job = work(of, one, signal).finally(async () => {
      ends.clear();
      if (!signal.aborted) await lookAgain(of, signal);
    });
    const settled = job.catch(() => undefined);
    jobs.add(settled);
    try {
      await job;
    } catch (error) {
      if (error instanceof BridgeFailure) throw error;
      throw error instanceof ActRefusal
        ? new BridgeFailure(troubles[error.trouble], error.message)
        : new BridgeFailure("failed", cloudProblem(error));
    } finally {
      jobs.delete(settled);
      acting.delete(id);
      changed();
    }
  };

  const save = <V extends "setup" | "variables">(
    id: string,
    verb: V,
    call: z.input<(typeof kitCalls)[V]>,
    held: Partial<CopyReport> = {},
  ): Promise<void> =>
    alone(
      id,
      ({ copy, report }) => {
        if (copy.state !== "on" || report?.step !== "ready") {
          throw new BridgeFailure("refused", "That copy isn't on. Wake it first.");
        }
        return "change";
      },
      async (of, one, signal) => {
        const client = await reach(of, signal);
        const { session } = await freshCopy(client, one.copy, false, signal);
        const { exitCode } = await callKit(client, session, verb, call, prepareMs);
        if (exitCode !== 0) {
          throw new BridgeFailure("failed", "That copy couldn't take the change. Try again.");
        }
        const fresh = await readReport(client, session).catch(() => null);
        one.report = fresh ?? (one.report && { ...one.report, ...held });
      },
    );

  const tell = async <V extends "close" | "key">(
    id: string,
    verb: V,
    call: z.input<(typeof kitCalls)[V]>,
  ): Promise<void> => {
    const of = team;
    const one = known.get(id);
    if (of === null || one?.copy.state !== "on") throw new BridgeFailure("refused", unreached);
    const { signal } = following;
    const job = (async () => {
      const client = await clientOf(of.id, signal);
      const fresh = (await client?.list(signal))?.find((copy) => placeOf(copy) === id);
      if (client === undefined || fresh?.state !== "on" || fresh.session !== one.copy.session) {
        throw new BridgeFailure("refused", unreached);
      }
      const { exitCode } = await callKit(client, fresh.session, verb, call, prepareMs);
      if (exitCode !== 0) throw new BridgeFailure("failed", unreached);
    })();
    jobs.add(job);
    try {
      await job;
    } catch (error) {
      if (!signal.aborted) console.error("Satellite couldn't reach a session in a copy", error);
      throw new BridgeFailure("failed", unreached);
    } finally {
      jobs.delete(job);
    }
  };

  const begin = (id: string, asked: Asked, region: string, taken: () => string | null): string => {
    const of = team;
    if (of === null) throw new BridgeFailure("refused", "Connect Vercel and pick a team first.");
    if (!read) throw new BridgeFailure("limit", "Satellite is still reading your cloud copies.");
    if (isFree(of.plan) && (asked.size === 8 || asked.quiet === "2h")) {
      throw new BridgeFailure("refused", needsPro);
    }
    const refusal = taken();
    if (refusal !== null) throw new BridgeFailure("refused", refusal);
    if ([...making.values()].some((one) => one.problem === null)) {
      throw new BridgeFailure("limit", "Satellite is still making another copy. Try again soon.");
    }
    making.clear();
    const entry = { asked, problem: null };
    making.set(id, entry);
    changed();
    const job = make(of, id, entry, region, following.signal);
    jobs.add(job);
    void job.finally(() => jobs.delete(job));
    return id;
  };

  return {
    act: (id: string, act: CloudAct, { unpushed, size, madeAt }: ActDetails): Promise<void> =>
      alone(
        id,
        ({ copy: { kind, state, madeAt: held }, report }, { plan }) => {
          const fits =
            act === "retry"
              ? kind === "project" && state === "on" && report?.step === "failed"
              : fitsAct(act, state);
          if (!fits || held !== madeAt) throw new BridgeFailure("refused", movedOn);
          if (size === 8 && isFree(plan)) throw new BridgeFailure("refused", needsPro);
          return act;
        },
        (of, one, signal) => perform(of, one, act, { unpushed, size, madeAt }, signal),
      ),
    tune: (id: string, asked: CopyTuning): Promise<void> =>
      alone(
        id,
        ({ copy: { state, quiet, keep } }, { plan }) => {
          if (state !== "on" && state !== "asleep") throw new BridgeFailure("refused", movedOn);
          if (asked.quiet === "2h" && quiet !== "2h" && isFree(plan)) {
            throw new BridgeFailure("refused", needsPro);
          }
          return state === "asleep" && keep !== (asked.keep ?? keep) ? "keep" : "change";
        },
        async (of, one, signal) => {
          const client = await reach(of, signal);
          const fresh = await freshCopy(client, one.copy, false, signal);
          const wake = async (copy: CloudCopy) =>
            wakeCopy(await reach(of, AbortSignal.timeout(undoMs)), copy, signal, client);
          await tuneCopy(client, fresh, asked, wake, cloudProblem, signal);
        },
      ),
    setUp: (id: string, setup: string) => save(id, "setup", { setup }),
    keepVariables: (id: string, variables: CopyVariable[]) =>
      save(id, "variables", { variables }, { variables }),
    view: (): CloudView["copies"] => ({
      read,
      problem,
      list: [
        ...[...known.values()].flatMap((one) =>
          shownCopy(one, acting.get(placeOf(one.copy)), team === null || isFree(team.plan)),
        ),
        ...[...making].map(([id, one]) => shownMaking(id, one)),
      ],
    }),
    follow(next: Team | null): void {
      const moved = next?.id !== team?.id;
      team = next;
      if (!moved) return;
      following.abort();
      following = new AbortController();
      known.clear();
      making.clear();
      read = false;
      problem = null;
      if (next !== null) void keepLooking(next, following.signal);
    },
    isCopy: (id: string): boolean => known.has(id),
    inside: (id: string): string => (isDeckCopy(id) ? deckId : id),
    status: (id: string, session: string): SessionStatus | undefined =>
      known.get(id)?.report?.sessions.find((one) => one.id === session)?.status,
    async open(id: string, call: SessionOpen): Promise<string[]> {
      const of = team;
      const one = known.get(id);
      if (of === null || one?.copy.state !== "on") {
        throw new BridgeFailure("refused", "That copy is asleep. Wake it first.");
      }
      const step = one.report?.step;
      const isReady = step === "ready" || (call.program === "github" && step === "github");
      if (!isReady) {
        throw new BridgeFailure(
          "refused",
          call.program === "github"
            ? "That copy isn't ready for a GitHub sign-in yet."
            : "That copy isn't ready yet.",
        );
      }
      const { signal } = following;
      const send: CloudSend = (request) => vercel.sender(of.id)({ ...request, signal });
      const project = await findProject(send);
      const listed = project && (await createCloudClient(send, project.id).list(signal));
      const copy = listed?.find((found) => placeOf(found) === id);
      if (project === undefined || copy?.state !== "on" || copy.session !== one.copy.session) {
        throw new BridgeFailure("refused", "That copy went to sleep meanwhile. Wake it first.");
      }
      return vercel.withAccount([
        ...["sandbox", "exec", "--interactive", "--no-extend-timeout"],
        ...["--project", project.id, "--scope", of.id, copyName(one.copy)],
        ...["--", "node", kitPath, ...kitArguments("open", call)],
      ]);
    },
    ask: async (
      id: string,
      channel: AskedChannel,
      request: unknown,
      page?: AbortSignal,
    ): Promise<unknown> => {
      const one = known.get(id);
      if (one?.client == null || one.copy.state !== "on" || one.report?.step !== "ready") {
        throw new BridgeFailure("refused", "That copy isn't on.");
      }
      const { client } = one;
      const { session } = one.copy;
      const late = AbortSignal.timeout(readMs);
      const ends = [following.signal, late, ...(page === undefined ? [] : [page])];
      if (channel === "files.find") {
        one.finding.abort();
        one.finding = new AbortController();
        ends.push(one.finding.signal);
      }
      const stop = AbortSignal.any(ends);
      try {
        const asking = () => askCopy(client, session, channel, request, stop);
        return await (channel === "processes.stop" ? asking() : one.inSlot(stop, asking));
      } catch (error) {
        if (error instanceof BridgeFailure) throw error;
        if (late.aborted) throw new BridgeFailure("failed", "That copy took too long to answer.");
        if (stop.aborted) throw new BridgeFailure("refused", "That read was stopped.");
        if (!(error instanceof CopyRefusal)) {
          throw new BridgeFailure("failed", cloudProblem(error));
        }
        throw new BridgeFailure(error.isGone ? "not-found" : "failed", error.message);
      }
    },
    close: (id: string, session: string) => tell(id, "close", { id: session }),
    heard: async (id: string, session: string, name: HeardKey): Promise<void> => {
      const since = known.get(id)?.report?.sessions.find((one) => one.id === session)?.since;
      if (since === undefined) return;
      await tell(id, "key", { id: session, name, since }).catch(() => undefined);
    },
    needing(): CopyNeeding[] {
      const waiting = [...known].flatMap(([projectId, one]) => {
        const { copy, report } = one;
        return copy.state !== "on" || report?.step !== "ready"
          ? []
          : report.sessions.flatMap(({ id, program, workspace, state, status, since }) =>
              state === "running" &&
              needsYou(status) &&
              listsPlace(one, workspace) &&
              program !== "shell" &&
              program !== "github"
                ? [
                    {
                      session: id,
                      since,
                      workspace: { projectId, workspace },
                      reason: program,
                    },
                  ]
                : [],
            );
      });
      const asking = new Set(waiting.map(({ session }) => session));
      for (const session of dismissed.keys()) if (!asking.has(session)) dismissed.delete(session);
      return waiting.filter(({ session, since }) => dismissed.get(session) !== since);
    },
    dismiss: (session: string): boolean => {
      const one = [...known.values()]
        .flatMap(({ report }) => report?.sessions ?? [])
        .find(({ id }) => id === session);
      if (one === undefined) return false;
      dismissed.set(session, one.since);
      changed();
      return true;
    },
    forgetDismissed: () => {
      dismissed.clear();
    },
    subject: ({ projectId, workspace }: WorkspaceRef): NoticeSubject | undefined => {
      const one = known.get(projectId);
      if (one === undefined || !listsPlace(one, workspace)) return undefined;
      if (one.copy.kind === "deck") {
        return { project: deckName, parent: null, workspace: null, deck: true, cloud: true };
      }
      const project = one.copy.repository?.split("/")[1];
      if (project === undefined) return undefined;
      const found = one.report?.workspaces.find(({ key }) => key === workspace);
      return { project, parent: null, workspace: found?.name ?? null, cloud: true };
    },
    add: (asked: AskedProject, region: string): string => {
      const name = asked.repository.toLowerCase();
      return begin(randomUUID(), asked, region, () =>
        [...known.values()].some(
          ({ copy }) => copy.kind === "project" && copy.repository?.toLowerCase() === name,
        )
          ? "That repository already has a cloud copy."
          : null,
      );
    },
    addDeck: (region: string): string =>
      begin(deckCopyId, deckChoices, region, () =>
        known.has(deckCopyId) || making.get(deckCopyId)?.problem === null ? hasDeck : null,
      ),
    async settled(): Promise<void> {
      await Promise.allSettled(jobs);
    },
    async stop(): Promise<void> {
      following.abort();
      await Promise.allSettled(jobs);
    },
  };
}
