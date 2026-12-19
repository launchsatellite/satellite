import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { z } from "zod";
import {
  CloudRefusal,
  createCloudClient,
  type CloudClient,
  type CloudSend,
} from "../../cloud/cloud-client.ts";
import {
  copyName,
  minuteMs,
  unknownWork,
  unpushedSoFar,
  unpushedTag,
  type CloudCopy,
} from "../../cloud/cloud-copy.ts";
import { hasWorkingAgent, leaseMs, readReport, stopNoted } from "../../cloud/copy-renewal.ts";
import {
  kitArguments,
  type CopyReport,
  type HeardKey,
  type kitCalls,
  type SessionOpen,
} from "../../cloud/kit-calls.ts";
import { callKit, kitPath, uploadKit, type Kit } from "../../cloud/kit-upload.ts";
import type {
  BridgeRequest,
  CloudAct,
  CloudCopyView,
  CloudTeam,
  CloudView,
  SessionStatus,
} from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { BridgeFailure } from "../bridge/registry.ts";
import { cloudProblem } from "./cloud-problem.ts";
import { findProject } from "./cloud-project.ts";
import type { Vercel } from "./vercel-command.ts";

type Team = Pick<CloudTeam, "id" | "plan">;
type Asked = BridgeRequest<"cloud.add">;
interface Making {
  readonly asked: Asked;
  readonly problem: string | null;
}
interface Known {
  readonly isNew: boolean;
  copy: CloudCopy;
  report: CopyReport | null;
  problem: string | null;
}

const listEveryMs = 60_000;
const againMs = 10_000;
const pauseMs = 1000;
const prepareMs = 30_000;
const undoMs = 40_000;
const lateMs = 4000;
const hobbyLimitMs = 45 * minuteMs;
const goneEveryMs = 2000;
const goneTries = 15;
const goneStatus = 404;
const asleepStatus = 410;
const movedOn = "That copy changed meanwhile. Try again.";
const base = { kind: "base", id: "base" } as const;

function refused(error: unknown, status: number): boolean {
  return error instanceof CloudRefusal && error.status === status;
}

function isFree(plan: CloudTeam["plan"]): boolean {
  return plan !== "pro" && plan !== "enterprise";
}

function shownMaking(id: string, { asked, problem }: Making): CloudCopyView {
  const { repository, agent, size, quiet } = asked;
  const state = problem === null ? "making" : "failed";
  const nothing = { working: false, unpushed: "", since: 0, workspaces: [], sessions: [] };
  return { id, repository, agent, size, quiet, state, step: "start", problem, ...nothing };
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

function leftIn({ step, unpushed }: CopyReport): string {
  const isUncloned = step === "github" || step === "clone" || step === "failed";
  return isUncloned ? "" : visibleText(unpushedTag(unpushed)).slice(0, 190);
}

function unpushedIn({ copy, report, problem }: Known): string {
  if (report === null) {
    return copy.state === "on" ? unpushedSoFar(copy.unpushed) : copy.unpushed;
  }
  return problem === null ? leftIn(report) : unpushedSoFar(leftIn(report));
}

const unreached = "Satellite couldn't reach that session. It may still run in the copy.";

const actStates = {
  stop: "stopping",
  wake: "waking",
  remove: "removing",
  retry: "making",
} as const;

function shownCopy(one: Known, act: CloudAct | undefined): CloudCopyView[] {
  const { copy, report, problem, isNew } = one;
  const { id, repository, agent, size, quiet, state } = copy;
  if (copy.kind !== "project" || repository === null) return [];
  const step = report?.step ?? (isNew ? "start" : null);
  const making = state === "on" && step !== null && step !== "ready";
  return [
    {
      ...{ id, repository, agent, size, quiet },
      state:
        act !== undefined
          ? actStates[act]
          : making
            ? step === "failed"
              ? "failed"
              : "making"
            : state,
      working: report?.sessions.some(({ status }) => status === "working") ?? false,
      unpushed: unpushedIn(one),
      since: copy.changedAt,
      workspaces: report?.workspaces ?? [],
      sessions: report?.sessions.filter(({ program }) => program !== "github") ?? [],
      step,
      problem: problem ?? problemOf(report),
    },
  ];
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
  const acting = new Map<string, CloudAct>();
  let looks = 0;

  const clientOf = async (id: string, signal: AbortSignal): Promise<CloudClient | undefined> => {
    const sender = vercel.sender(id);
    const send: CloudSend = (request) => {
      const signals = request.signal === undefined ? [signal] : [signal, request.signal];
      return sender({ ...request, signal: AbortSignal.any(signals) });
    };
    const project = await findProject(send);
    return project === undefined ? undefined : createCloudClient(send, project.id);
  };

  const watch = async (client: CloudClient, one: Known, signal: AbortSignal): Promise<void> => {
    const { session } = one.copy;
    if (watched.has(one)) return;
    watched.add(one);
    const isCurrent = () => !signal.aborted && known.get(one.copy.id) === one;
    let uploaded = false;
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
          if (next.stamp !== one.report?.stamp || one.problem !== null) {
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

  const look = async (client: CloudClient, signal: AbortSignal): Promise<void> => {
    looks += 1;
    const mine = looks;
    const isLatest = () => !signal.aborted && mine === looks;
    const earlier = [...known.keys()];
    const found = (await client.list(signal)).filter(({ kind }) => kind === "project");
    if (!isLatest()) return;
    for (const id of earlier) if (!found.some((copy) => copy.id === id)) known.delete(id);
    for (const copy of found) {
      if (unwanted.has(copy.id)) {
        await client.remove(copy).catch(() => undefined);
        if (!isLatest()) return;
        continue;
      }
      if (making.has(copy.id)) continue;
      const before = known.get(copy.id);
      const same = before?.copy.session === copy.session && copy.state === "on";
      const one = same ? before : { copy, report: null, problem: null, isNew: false };
      one.copy = copy;
      known.set(copy.id, one);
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

  const undo = async (of: Team, id: string): Promise<void> => {
    const signal = AbortSignal.timeout(undoMs);
    const client = await clientOf(of.id, signal);
    const remove = async (): Promise<boolean> => {
      try {
        await client?.remove({ kind: "project", id });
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
    asked: Asked,
    region: string,
    signal: AbortSignal,
  ): Promise<void> => {
    const { repository, agent, size, quiet, setup } = asked;
    const ref = { kind: "project", id } as const;
    let started = false;
    let made = false;
    try {
      const client = await clientOf(of.id, signal);
      if (client === undefined) {
        throw new BridgeFailure("not-found", "The base sandbox is gone. Set it up again.");
      }
      const script = await kit();
      started = true;
      const copy = await client.fork(
        base,
        ref,
        { repository, agent, quiet, keep: false, unpushed: unknownWork },
        {
          size,
          region,
          limitMs: isFree(of.plan) ? hobbyLimitMs : leaseMs,
          network: { kind: "listed", hosts: [] },
        },
      );
      await uploadKit(client, copy.session, script);
      const call = { copy: id, repository, setup };
      const { exitCode } = await callKit(client, copy.session, "prepare", call, prepareMs);
      if (exitCode !== 0)
        throw new BridgeFailure("failed", "The new copy didn't start. Try again.");
      signal.throwIfAborted();
      made = true;
      making.delete(id);
      const on = { ...copy, state: "on" } as const;
      const one: Known = { copy: on, report: null, problem: null, isNew: true };
      known.set(id, one);
      changed();
      void watch(client, one, signal);
    } catch (error) {
      if (made) return;
      const said = signal.aborted ? "" : cloudProblem(error);
      if (started) unwanted.add(id);
      const left = !started
        ? ""
        : await undo(of, id).then(
            () => "",
            () => " A part of it may be left in satellite-cloud on vercel.com.",
          );
      if (signal.aborted) making.delete(id);
      else making.set(id, { asked, problem: `${said.slice(0, 200)}${left}` });
      changed();
    }
  };

  const gone = async (
    client: CloudClient,
    { id, saved }: CloudCopy,
    signal: AbortSignal,
  ): Promise<boolean> => {
    const isGone = async () => {
      const others = await client.list(signal);
      if (others.some((copy) => copy.id === id)) return false;
      if (saved === null || others.some((copy) => copy.saved === saved)) return true;
      return client.savedUntil(saved).then(
        () => false,
        (error: unknown) => refused(error, goneStatus),
      );
    };
    for (let tries = 0; tries < goneTries; tries += 1) {
      if (await isGone().catch(() => false)) return true;
      await delay(goneEveryMs, undefined, { signal });
    }
    return false;
  };

  const readNow = async (client: CloudClient, one: Known): Promise<void> => {
    try {
      one.report = await readReport(client, one.copy.session);
      one.problem = null;
    } catch (error) {
      if (refused(error, asleepStatus)) throw new BridgeFailure("refused", movedOn);
      one.problem = cloudProblem(error);
    }
  };

  const acts: Record<
    CloudAct,
    (client: CloudClient, one: Known, signal: AbortSignal) => Promise<void>
  > = {
    async stop(client, one) {
      await readNow(client, one);
      const isWorking = one.report !== null && hasWorkingAgent(one.report);
      await stopNoted(client, one.copy, unpushedIn(one), isWorking);
    },
    async wake(client, { copy }, signal) {
      await client.noteUnpushed(copy, unpushedSoFar(copy.unpushed));
      signal.throwIfAborted();
      await client.wake(copy);
    },
    async remove(client, { copy }, signal) {
      await client.remove(copy);
      if (await gone(client, copy, signal)) return;
      throw new BridgeFailure(
        "failed",
        "Vercel hasn't confirmed that every file is gone. Check satellite-cloud on vercel.com.",
      );
    },
    async retry(client, { copy }) {
      const call = { copy: copy.id, repository: copy.repository, setup: null };
      const { exitCode } = await callKit(client, copy.session, "prepare", call, prepareMs);
      if (exitCode !== 0) throw new BridgeFailure("failed", "The copy didn't try again.");
    },
  };

  const perform = async (
    of: Team,
    one: Known,
    act: CloudAct,
    unpushed: string,
    signal: AbortSignal,
  ) => {
    const limit = act === "wake" ? AbortSignal.timeout(undoMs) : signal;
    const client = await clientOf(of.id, limit);
    if (client === undefined) throw new BridgeFailure("not-found", "That copy is gone.");
    const fresh = (await client.list(signal)).find(({ id }) => id === one.copy.id);
    if (fresh === undefined) throw new BridgeFailure("not-found", "That copy is gone.");
    if (
      fresh.state !== one.copy.state ||
      (act !== "remove" && fresh.session !== one.copy.session)
    ) {
      throw new BridgeFailure("refused", movedOn);
    }
    const isSame = fresh.session === one.copy.session;
    const current = isSame ? one : { ...one, report: null, problem: null };
    current.copy = fresh;
    if (act === "remove") {
      if (fresh.state === "on") await readNow(client, current);
      if (unpushedIn(current) !== unpushed) {
        throw new BridgeFailure("refused", "Its unpushed work changed meanwhile. Look again.");
      }
    }
    await acts[act](client, current, signal);
    if (act === "remove") known.delete(fresh.id);
  };

  const runAct = async (
    of: Team,
    one: Known,
    act: CloudAct,
    unpushed: string,
    signal: AbortSignal,
  ) => {
    try {
      await perform(of, one, act, unpushed, signal);
    } finally {
      if (!signal.aborted) await lookAgain(of, signal);
    }
  };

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
      const fresh = (await client?.list(signal))?.find((copy) => copy.id === id);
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

  return {
    async act(id: string, act: CloudAct, unpushed: string): Promise<void> {
      const of = team;
      const one = known.get(id);
      if (of === null || one === undefined) {
        throw new BridgeFailure("not-found", "That cloud copy isn't on this team.");
      }
      if (acting.has(id)) {
        throw new BridgeFailure("limit", "Satellite is still working on that copy.");
      }
      const { state } = one.copy;
      const fits = {
        stop: state === "on",
        wake: state === "asleep" || state === "failed",
        remove: true,
        retry: state === "on" && one.report?.step === "failed",
      };
      if (!fits[act]) throw new BridgeFailure("refused", movedOn);
      acting.set(id, act);
      changed();
      const job = runAct(of, one, act, unpushed, following.signal);
      const settled = job.then(
        () => undefined,
        () => undefined,
      );
      jobs.add(settled);
      try {
        await job;
      } catch (error) {
        throw error instanceof BridgeFailure
          ? error
          : new BridgeFailure("failed", cloudProblem(error));
      } finally {
        jobs.delete(settled);
        acting.delete(id);
        changed();
      }
    },
    view: (): CloudView["copies"] => ({
      read,
      problem,
      list: [
        ...[...known.values()].flatMap((one) => shownCopy(one, acting.get(one.copy.id))),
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
    status: (id: string, session: string): SessionStatus | undefined =>
      known.get(id)?.report?.sessions.find((one) => one.id === session)?.status,
    async open(id: string, call: SessionOpen): Promise<string[]> {
      const of = team;
      const one = known.get(id);
      if (of === null || one?.copy.state !== "on") {
        throw new BridgeFailure("refused", "That copy is asleep. Wake it first.");
      }
      const step = one.report?.step;
      const isReady = call.program === "github" ? step === "github" : step === "ready";
      if (!isReady) {
        throw new BridgeFailure(
          "refused",
          call.program === "github"
            ? "That copy isn't waiting for a GitHub sign-in."
            : "That copy isn't ready yet.",
        );
      }
      const { signal } = following;
      const send: CloudSend = (request) => vercel.sender(of.id)({ ...request, signal });
      const project = await findProject(send);
      const listed = project && (await createCloudClient(send, project.id).list(signal));
      const copy = listed?.find((found) => found.id === id);
      if (project === undefined || copy?.state !== "on" || copy.session !== one.copy.session) {
        throw new BridgeFailure("refused", "That copy went to sleep meanwhile. Wake it first.");
      }
      return vercel.withAccount([
        ...["sandbox", "exec", "--interactive", "--no-extend-timeout"],
        ...["--project", project.id, "--scope", of.id, copyName(one.copy)],
        ...["--", "node", kitPath, ...kitArguments("open", call)],
      ]);
    },
    close: (id: string, session: string) => tell(id, "close", { id: session }),
    heard: (id: string, session: string, name: HeardKey) =>
      tell(id, "key", { id: session, name }).catch(() => undefined),
    add(asked: Asked, region: string): string {
      const of = team;
      if (of === null) throw new BridgeFailure("refused", "Connect Vercel and pick a team first.");
      if (!read) throw new BridgeFailure("limit", "Satellite is still reading your cloud copies.");
      if (isFree(of.plan) && (asked.size === 8 || asked.quiet === "2h")) {
        throw new BridgeFailure("refused", "That size or quiet time needs Vercel's Pro plan.");
      }
      if ([...making.values()].some((one) => one.problem === null)) {
        throw new BridgeFailure("limit", "Satellite is still making another copy. Try again soon.");
      }
      const name = asked.repository.toLowerCase();
      if ([...known.values()].some(({ copy }) => copy.repository?.toLowerCase() === name)) {
        throw new BridgeFailure("refused", "That repository already has a cloud copy.");
      }
      for (const [id, one] of making) if (one.problem !== null) making.delete(id);
      const id = randomUUID();
      making.set(id, { asked, problem: null });
      changed();
      const job = make(of, id, asked, region, following.signal);
      jobs.add(job);
      void job.finally(() => jobs.delete(job));
      return id;
    },
    async settled(): Promise<void> {
      await Promise.allSettled(jobs);
    },
    async stop(): Promise<void> {
      following.abort();
      await Promise.allSettled(jobs);
    },
  };
}
