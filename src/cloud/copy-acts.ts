import { setTimeout as delay } from "node:timers/promises";
import { CloudRefusal, CloudTrouble, type CloudClient, type CopyTuning } from "./cloud-client.ts";
import {
  minuteMs,
  unpushedSoFar,
  type CloudCopy,
  type CopySize,
  type CopyState,
} from "./cloud-copy.ts";
import type { CloudTeam } from "../shared/bridge-contract.ts";
import { hasWorkingAgent } from "./copy-quiet.ts";
import { readReport, stopNoted } from "./copy-renewal.ts";
import { callKit } from "./kit-upload.ts";
import { unpushedIn, type ReadCopy } from "./unpushed-work.ts";

export type CopyAct = "stop" | "restart" | "resize" | "wake" | "remove";
export type SeenCopy = Pick<CloudCopy, "id" | "state" | "session">;
export type ActTrouble = "gone" | "changed" | "unconfirmed";

const goneEveryMs = 3000;
const goneTries = 60;
const asleepEveryMs = 2000;
const asleepTries = 45;
const prepareMs = 30_000;
const savedWithinMs = 24 * 60 * minuteMs;
const goneStatus = 404;
const asleepStatus = 410;
export const movedOn = "That copy changed meanwhile. Try again.";
export const needsPro = "That size or quiet time needs Vercel's Pro plan.";
const stillSaving =
  "That copy is still stopping, so Vercel hasn't confirmed the change yet. Once it's asleep, its settings show what Vercel holds.";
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

export function isFree(plan: CloudTeam["plan"]): boolean {
  return plan !== "pro" && plan !== "enterprise";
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
  reader = client,
): Promise<CloudCopy> {
  const end = (await savedEnd(reader, copy)) ?? Infinity;
  if (end <= Date.now()) {
    throw new ActRefusal("gone", "That copy's files are gone after 30 unused days. Remove it.");
  }
  await client.noteUnpushed(copy, unpushedSoFar(copy.unpushed));
  signal.throwIfAborted();
  return client.wake(copy);
}

async function untilAsleep(
  client: CloudClient,
  { id, session }: CloudCopy,
  late: string,
  signal: AbortSignal,
): Promise<CloudCopy> {
  for (let tries = 0; tries < asleepTries; tries += 1) {
    const copy = (await client.list(signal)).find((one) => one.id === id);
    if (copy === undefined) throw new ActRefusal("gone", "That copy is gone.");
    if (copy.session !== session) throw new ActRefusal("changed", movedOn);
    if (copy.state === "asleep") return copy;
    if (copy.state === "failed") {
      throw new ActRefusal("unconfirmed", "That copy stopped, but Vercel says saving it failed.");
    }
    await delay(asleepEveryMs, undefined, { signal });
  }
  throw new ActRefusal("unconfirmed", late);
}

export async function sleepCopy(
  client: CloudClient,
  one: ReadCopy,
  said: (error: unknown) => string,
  signal: AbortSignal,
  late = "That copy is still stopping. Wake it once it's asleep.",
): Promise<CloudCopy> {
  await stopCopy(client, one, said);
  return untilAsleep(client, one.copy, late, signal);
}

export async function restartCopy(
  client: CloudClient,
  one: ReadCopy,
  wake: (copy: CloudCopy) => Promise<CloudCopy>,
  said: (error: unknown) => string,
  signal: AbortSignal,
): Promise<void> {
  await wake(await sleepCopy(client, one, said, signal));
}

export async function resizeCopy(
  client: CloudClient,
  one: ReadCopy,
  size: CopySize,
  wake: (copy: CloudCopy) => Promise<CloudCopy>,
  said: (error: unknown) => string,
  signal: AbortSignal,
): Promise<void> {
  const isOn = one.copy.state === "on";
  const asleep = isOn ? await sleepCopy(client, one, said, signal) : one.copy;
  const sized = await client.resize(asleep, size);
  if (isOn) await wake(sized);
}

export async function retryCopy(
  client: CloudClient,
  { id, repository, session }: CloudCopy,
): Promise<void> {
  const call = { copy: id, repository, setup: null };
  const { exitCode } = await callKit(client, session, "prepare", call, prepareMs);
  if (exitCode !== 0) throw new CloudTrouble("The copy didn't try again.");
}

export async function savedEnd(
  client: CloudClient,
  { saved }: Pick<CloudCopy, "saved">,
): Promise<number | null | undefined> {
  if (saved === null) return undefined;
  return client.savedUntil(saved).catch((error: unknown) => {
    if (refused(error, goneStatus)) return 0;
    throw error;
  });
}

async function confirmKept(
  client: CloudClient,
  copy: CloudCopy,
  before: boolean,
  keep: boolean,
): Promise<void> {
  const { deletedAt } = copy;
  const until = await savedEnd(client, copy).catch(() => undefined);
  const isRight = keep
    ? until === null
    : typeof until === "number" &&
      deletedAt !== null &&
      Math.abs(until - deletedAt) < savedWithinMs;
  if (isRight) return;
  const put = await client.tune(copy, { keep: before }).then(
    () => "so Satellite put your earlier choice back",
    () => "and Satellite couldn't put your earlier choice back",
  );
  throw new ActRefusal(
    "unconfirmed",
    `Vercel hasn't confirmed how long it keeps that copy's files, ${put}. Wake it, then choose again.`,
  );
}

export async function tuneCopy(
  client: CloudClient,
  copy: CloudCopy,
  asked: CopyTuning,
  wake: (copy: CloudCopy) => Promise<CloudCopy>,
  said: (error: unknown) => string,
  signal: AbortSignal,
): Promise<void> {
  const { keep } = asked;
  if (keep === undefined) {
    await client.tune(copy, asked);
    return;
  }
  if (copy.state !== "asleep") {
    const tuned = await client.tune(copy, asked);
    if (tuned.state === "on") return;
    await confirmKept(
      client,
      await untilAsleep(client, tuned, stillSaving, signal),
      copy.keep,
      keep,
    );
    return;
  }
  const until = await savedEnd(client, copy);
  if (until !== undefined && (until === null) === keep) {
    await client.tune(copy, asked);
    return;
  }
  const tuned = await client.tune(await wake(copy), asked);
  const one = { copy: tuned, report: null, problem: null };
  await confirmKept(client, await sleepCopy(client, one, said, signal, stillSaving), !keep, keep);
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
