import { setTimeout as delay } from "node:timers/promises";
import { CloudRefusal, type CloudClient } from "./cloud-client.ts";
import { unknownWork, unpushedTag, type CloudCopy, type CopyState } from "./cloud-copy.ts";
import { readReport } from "./copy-renewal.ts";
import type { CopyReport } from "./kit-calls.ts";
import { unpushedIn, unpushedSoFar } from "./unpushed-work.ts";

export type SeenCopy = Pick<CloudCopy, "id" | "state" | "session">;
export type ActTrouble = "gone" | "changed" | "unconfirmed";

const goneEveryMs = 2000;
const goneTries = 15;
const goneMs = 60_000;
const goneStatus = 404;
const asleepStatus = 410;
const sentences: Readonly<Record<ActTrouble, string>> = {
  gone: "That copy is gone.",
  changed: "That copy changed meanwhile. Try again.",
  unconfirmed:
    "Vercel hasn't confirmed that every file is gone. Check satellite-cloud on vercel.com.",
};

export class ActRefusal extends Error {
  readonly trouble: ActTrouble;
  constructor(trouble: ActTrouble) {
    super(sentences[trouble]);
    this.trouble = trouble;
  }
}

function refused(error: unknown, status: number): boolean {
  return error instanceof CloudRefusal && error.status === status;
}

async function freshCopy(client: CloudClient, seen: SeenCopy): Promise<CloudCopy> {
  const fresh = (await client.list()).find(({ id, kind }) => kind !== "base" && id === seen.id);
  if (fresh === undefined) throw new ActRefusal("gone");
  if (fresh.state !== seen.state || fresh.session !== seen.session) throw new ActRefusal("changed");
  return fresh;
}

function inState(copy: CloudCopy, ...states: readonly CopyState[]): CloudCopy {
  if (!states.includes(copy.state)) throw new ActRefusal("changed");
  return copy;
}

async function freshReport(
  client: CloudClient,
  { session }: CloudCopy,
): Promise<CopyReport | null> {
  try {
    return await readReport(client, session);
  } catch (error) {
    if (refused(error, asleepStatus)) throw new ActRefusal("changed");
    return null;
  }
}

async function holdsFiles(client: CloudClient, saved: string): Promise<boolean> {
  try {
    await client.savedUntil(saved);
    return true;
  } catch (error) {
    if (refused(error, goneStatus)) return false;
    throw error;
  }
}

async function isGone(
  client: CloudClient,
  { id, saved }: CloudCopy,
  limit: AbortSignal,
): Promise<boolean> {
  try {
    if ((await client.list(limit)).some((copy) => copy.id === id)) return false;
    return saved === null || !(await holdsFiles(client, saved));
  } catch {
    return false;
  }
}

export async function stopCopy(client: CloudClient, seen: SeenCopy): Promise<void> {
  const copy = inState(await freshCopy(client, seen), "on");
  const report = await freshReport(client, copy);
  await client.noteUnpushed(copy, report === null ? unknownWork : unpushedTag(report.unpushed));
  await client.stop(copy.session);
}

export async function wakeCopy(client: CloudClient, seen: SeenCopy): Promise<void> {
  const copy = inState(await freshCopy(client, seen), "asleep", "failed");
  await client.noteUnpushed(copy, unpushedSoFar(copy.unpushed));
  await client.wake(copy);
}

export async function removeCopy(
  client: CloudClient,
  seen: SeenCopy,
  shownUnpushed: string,
): Promise<void> {
  const copy = await freshCopy(client, seen);
  const report = copy.state === "on" ? await freshReport(client, copy) : null;
  if (unpushedIn(copy, report) !== shownUnpushed) throw new ActRefusal("changed");
  await client.remove(copy);
  const limit = AbortSignal.timeout(goneMs);
  for (let tries = 0; tries < goneTries && !limit.aborted; tries += 1) {
    if (await isGone(client, copy, limit)) return;
    await delay(goneEveryMs);
  }
  throw new ActRefusal("unconfirmed");
}
