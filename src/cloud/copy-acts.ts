import { setTimeout as delay } from "node:timers/promises";
import { CloudRefusal, type CloudClient, type CopyTuning } from "./cloud-client.ts";
import { minuteMs, unpushedSoFar, type CloudCopy, type CopyState } from "./cloud-copy.ts";
import { hasWorkingAgent, readReport, stopNoted } from "./copy-renewal.ts";
import { unpushedIn, type ReadCopy } from "./unpushed-work.ts";

export type CopyAct = "stop" | "restart" | "resize" | "wake" | "remove";
export type SeenCopy = Pick<CloudCopy, "id" | "state" | "session">;
export type ActTrouble = "gone" | "changed" | "unconfirmed";

const goneEveryMs = 3000;
const goneTries = 60;
const asleepEveryMs = 2000;
const asleepTries = 45;
const savedWithinMs = 24 * 60 * minuteMs;
const goneStatus = 404;
const asleepStatus = 410;
export const movedOn = "That copy changed meanwhile. Try again.";
const unlisted =
  "That copy is no longer in the list, but Satellite couldn't confirm that its files are gone. Check satellite-cloud on vercel.com.";

export class ActRefusal extends Error {
  readonly trouble: ActTrouble;
  constructor(trouble: ActTrouble, message: string) {
    super(message);
    this.trouble = trouble;
  }
}

function refused(error: unknown, status: number): boolean {
  return error instanceof CloudRefusal && error.status === status;
}

async function readNow(
  client: CloudClient,
  one: ReadCopy,
  said: (error: unknown) => string,
): Promise<void> {
  try {
    one.report = await readReport(client, one.copy.session);
    one.problem = null;
  } catch (error) {
    if (refused(error, asleepStatus)) throw new ActRefusal("changed", movedOn);
    one.problem = said(error);
  }
}

async function isGone(
  client: CloudClient,
  { id, saved }: CloudCopy,
  signal: AbortSignal,
): Promise<boolean> {
  const others = await client.list(signal);
  if (others.some((copy) => copy.id === id)) return false;
  if (saved === null || others.some((copy) => copy.saved === saved)) return true;
  return client.savedUntil(saved).then(
    () => false,
    (error: unknown) => refused(error, goneStatus),
  );
}

export function fitsAct(act: CopyAct, state: CopyState): boolean {
  if (act === "stop" || act === "restart") return state === "on";
  if (act === "resize") return state === "on" || state === "asleep";
  return act === "remove" || state === "asleep" || state === "failed";
}

export async function freshCopy(
  client: CloudClient,
  seen: SeenCopy,
  isRemoval: boolean,
  signal: AbortSignal,
): Promise<CloudCopy> {
  const fresh = (await client.list(signal)).find(
    ({ id, kind }) => kind !== "base" && id === seen.id,
  );
  if (fresh === undefined) {
    throw isRemoval
      ? new ActRefusal("unconfirmed", unlisted)
      : new ActRefusal("gone", "That copy is gone.");
  }
  if (fresh.state !== seen.state || (!isRemoval && fresh.session !== seen.session)) {
    throw new ActRefusal("changed", movedOn);
  }
  if (!isRemoval && fresh.deletedAt !== null && fresh.deletedAt <= Date.now()) {
    throw new ActRefusal("gone", "That copy's files are gone after 30 unused days. Remove it.");
  }
  return fresh;
}

export async function stopCopy(
  client: CloudClient,
  one: ReadCopy,
  said: (error: unknown) => string,
): Promise<void> {
  await readNow(client, one, said);
  const isWorking = one.report !== null && hasWorkingAgent(one.report);
  await stopNoted(client, one.copy, unpushedIn(one), isWorking);
}

export async function wakeCopy(
  client: CloudClient,
  copy: CloudCopy,
  signal: AbortSignal,
): Promise<CloudCopy> {
  await client.noteUnpushed(copy, unpushedSoFar(copy.unpushed));
  signal.throwIfAborted();
  return client.wake(copy);
}

export async function sleepCopy(
  client: CloudClient,
  one: ReadCopy,
  said: (error: unknown) => string,
  signal: AbortSignal,
): Promise<CloudCopy> {
  await stopCopy(client, one, said);
  for (let tries = 0; tries < asleepTries; tries += 1) {
    const copy = (await client.list(signal)).find(({ id }) => id === one.copy.id);
    if (copy === undefined) throw new ActRefusal("gone", "That copy is gone.");
    if (copy.session !== one.copy.session) throw new ActRefusal("changed", movedOn);
    if (copy.state === "asleep") return copy;
    if (copy.state === "failed") {
      throw new ActRefusal("unconfirmed", "That copy stopped, but Vercel says saving it failed.");
    }
    await delay(asleepEveryMs, undefined, { signal });
  }
  throw new ActRefusal("unconfirmed", "That copy is still stopping. Wake it once it's asleep.");
}

async function confirmKept(client: CloudClient, copy: CloudCopy, keep: boolean): Promise<void> {
  const { saved, deletedAt } = copy;
  const until = saved === null ? undefined : await client.savedUntil(saved);
  const isRight = keep
    ? until === null
    : typeof until === "number" &&
      deletedAt !== null &&
      Math.abs(until - deletedAt) < savedWithinMs;
  if (!isRight) {
    throw new ActRefusal(
      "unconfirmed",
      "Vercel hasn't confirmed how long it keeps that copy's files. Wake it, then choose again.",
    );
  }
}

export async function tuneCopy(
  client: CloudClient,
  copy: CloudCopy,
  asked: CopyTuning,
  wake: (copy: CloudCopy) => Promise<CloudCopy>,
  said: (error: unknown) => string,
  signal: AbortSignal,
): Promise<void> {
  const { keep = copy.keep } = asked;
  if (copy.state !== "asleep" || copy.keep === keep) {
    await client.tune(copy, asked);
    return;
  }
  const tuned = await client.tune(await wake(copy), asked);
  const one = { copy: tuned, report: null, problem: null };
  await confirmKept(client, await sleepCopy(client, one, said, signal), keep);
}

export async function removeCopy(
  client: CloudClient,
  one: ReadCopy,
  unpushed: string,
  said: (error: unknown) => string,
  signal: AbortSignal,
): Promise<void> {
  if (one.copy.state === "on") await readNow(client, one, said);
  if (unpushedIn(one) !== unpushed) {
    throw new ActRefusal("changed", "Its unpushed work changed meanwhile. Look again.");
  }
  await client.remove(one.copy).catch((error: unknown) => {
    throw refused(error, goneStatus) ? new ActRefusal("unconfirmed", unlisted) : error;
  });
  for (let tries = 0; tries < goneTries && !signal.aborted; tries += 1) {
    if (await isGone(client, one.copy, signal).catch(() => false)) return;
    await delay(goneEveryMs, undefined, { signal }).catch(() => undefined);
  }
  throw new ActRefusal(
    "unconfirmed",
    "Vercel hasn't confirmed that every file is gone. Check satellite-cloud on vercel.com.",
  );
}
