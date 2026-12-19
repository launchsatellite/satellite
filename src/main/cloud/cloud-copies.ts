import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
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
  unpushedTag,
  type CloudCopy,
} from "../../cloud/cloud-copy.ts";
import { leaseMs, readReport } from "../../cloud/copy-renewal.ts";
import { kitArguments, type CopyReport } from "../../cloud/kit-calls.ts";
import { callKit, kitPath, uploadKit, type Kit } from "../../cloud/kit-upload.ts";
import type {
  BridgeRequest,
  CloudAct,
  CloudCopyView,
  CloudTeam,
  CloudView,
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
  act?: CloudAct | undefined;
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
  const nothing = { working: false, unpushed: "" };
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

function unpushedIn({ copy, report }: Known): string {
  if (report === null) return copy.unpushed;
  if (report.step === "github" || report.step === "clone" || report.step === "failed") return "";
  return visibleText(unpushedTag(report.unpushed)).slice(0, 200);
}

const actStates = {
  stop: "stopping",
  wake: "waking",
  remove: "removing",
  retry: "making",
} as const;

function shownCopy(one: Known): CloudCopyView[] {
  const { copy, report, problem, isNew, act } = one;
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
    const earlier = [...known.keys()];
    const found = (await client.list(signal)).filter(({ kind }) => kind === "project");
    if (signal.aborted) return;
    for (const id of earlier) if (!found.some((copy) => copy.id === id)) known.delete(id);
    for (const copy of found) {
      if (unwanted.has(copy.id)) {
        await client.remove(copy).catch(() => undefined);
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

  const gone = async (client: CloudClient, { id, saved }: CloudCopy): Promise<boolean> => {
    for (let tries = 0; tries < goneTries; tries += 1) {
      const listed = (await client.list()).some((copy) => copy.id === id);
      const kept =
        saved !== null &&
        (await client.savedUntil(saved).then(
          () => true,
          (error: unknown) => {
            if (refused(error, goneStatus)) return false;
            throw error;
          },
        ));
      if (!listed && !kept) return true;
      await delay(goneEveryMs);
    }
    return false;
  };

  const acts: Record<CloudAct, (client: CloudClient, one: Known) => Promise<void>> = {
    async stop(client, { copy }) {
      const last = await readReport(client, copy.session).catch(() => undefined);
      const left = last === undefined ? unknownWork : unpushedTag(last.unpushed);
      await client.noteUnpushed(copy, left);
      await client.stop(copy.session);
    },
    async wake(client, { copy }) {
      await client.wake(copy);
    },
    async remove(client, { copy }) {
      await client.remove(copy);
      if (await gone(client, copy)) return;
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

  const runAct = async (of: Team, one: Known, act: CloudAct, signal: AbortSignal) => {
    const client = await clientOf(of.id, signal);
    if (client === undefined) throw new BridgeFailure("not-found", "That copy is gone.");
    const fresh = (await client.list(signal)).find(({ id }) => id === one.copy.id);
    if (fresh === undefined) throw new BridgeFailure("not-found", "That copy is gone.");
    if (
      fresh.state !== one.copy.state ||
      (act !== "remove" && fresh.session !== one.copy.session)
    ) {
      await look(client, signal);
      throw new BridgeFailure("refused", "That copy changed meanwhile. Try again.");
    }
    await acts[act](client, { ...one, copy: fresh });
    if (act !== "retry") known.delete(one.copy.id);
    await look(client, signal);
  };

  return {
    async act(id: string, act: CloudAct): Promise<void> {
      const of = team;
      const one = known.get(id);
      if (of === null || one === undefined) {
        throw new BridgeFailure("not-found", "That cloud copy isn't on this team.");
      }
      if (one.act !== undefined) {
        throw new BridgeFailure("limit", "Satellite is still working on that copy.");
      }
      const { state } = one.copy;
      const fits = {
        stop: state === "on",
        wake: state === "asleep" || state === "failed",
        remove: true,
        retry: state === "on" && one.report?.step === "failed",
      };
      if (!fits[act]) throw new BridgeFailure("refused", "That copy changed meanwhile. Try again.");
      one.act = act;
      changed();
      const job = runAct(of, one, act, following.signal);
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
        one.act = undefined;
        changed();
      }
    },
    view: (): CloudView["copies"] => ({
      read,
      problem,
      list: [
        ...[...known.values()].flatMap(shownCopy),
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
    async githubSignIn(id: string): Promise<string[]> {
      const of = team;
      const one = known.get(id);
      if (of === null || one?.copy.state !== "on" || one.report?.step !== "github") {
        throw new BridgeFailure("refused", "That copy isn't waiting for a GitHub sign-in.");
      }
      const { signal } = following;
      const send: CloudSend = (request) => vercel.sender(of.id)({ ...request, signal });
      const project = await findProject(send);
      const listed = project && (await createCloudClient(send, project.id).list(signal));
      const copy = listed?.find((found) => found.id === id);
      if (project === undefined || copy?.state !== "on" || copy.session !== one.copy.session) {
        throw new BridgeFailure("refused", "That copy went to sleep meanwhile. Wake it first.");
      }
      const call = {
        id,
        program: "github",
        agent: null,
        workspace: "main",
        command: null,
        firstMessage: null,
      } as const;
      return vercel.withAccount([
        ...["sandbox", "exec", "--interactive", "--no-extend-timeout"],
        ...["--project", project.id, "--scope", of.id, copyName(one.copy)],
        ...["--", "node", kitPath, ...kitArguments("open", call)],
      ]);
    },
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
