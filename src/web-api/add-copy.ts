import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { CloudRefusal, CloudTrouble, type CloudClient } from "../cloud/cloud-client.ts";
import { baseId, unknownWork, type CloudCopy, type CopyRef } from "../cloud/cloud-copy.ts";
import { ActRefusal } from "../cloud/copy-acts.ts";
import { leaseMs } from "../cloud/copy-renewal.ts";
import { hobbyLimitMs } from "../cloud/copy-view.ts";
import { callKit, uploadKit, type Kit } from "../cloud/kit-upload.ts";
import type { WebCall } from "../cloud/web-calls.ts";
import { WebRefusal } from "./guard.ts";

type NewCopy = Extract<WebCall, { call: "add" }>;

const copiesLimit = 20;
const prepareMs = 30_000;
const lateMs = 4000;
const base = { kind: "base", id: baseId } as const;
const unstarted = "The new copy didn't start.";

function refused(message: string): WebRefusal {
  return new WebRefusal(422, "refused", message);
}

function roomProblem(copies: readonly CloudCopy[], repository: string): string | undefined {
  const projects = copies.filter(({ kind }) => kind === "project");
  const name = repository.toLowerCase();
  if (projects.some((copy) => copy.repository?.toLowerCase() === name)) {
    return "That repository already has a cloud copy.";
  }
  return projects.length < copiesLimit
    ? undefined
    : `The web app makes at most ${String(copiesLimit)} copies. Remove one you no longer need.`;
}

function baseIn(copies: readonly CloudCopy[], agent: NewCopy["agent"]): CloudCopy {
  const found = copies.find(({ kind }) => kind === "base");
  if (found === undefined || Object.keys(found.installed).length === 0) {
    throw refused("Set up the base sandbox in Satellite on your computer first.");
  }
  if (found.installed[agent] === undefined) {
    throw refused("Install that agent in Satellite on your computer first.");
  }
  if (found.state !== "asleep") {
    throw refused(
      "The base sandbox isn't asleep yet. Try again in a moment, or look at it in Satellite on your computer.",
    );
  }
  return found;
}

function mayStillLand(error: unknown): boolean {
  return !(error instanceof CloudRefusal && error.status >= 400 && error.status < 500);
}

async function undo(
  client: CloudClient,
  ref: CopyRef,
  madeAt: number | null,
  isUnsure: boolean,
): Promise<void> {
  for (const waitMs of [0, lateMs]) {
    await delay(waitMs);
    try {
      await client.remove(ref, madeAt);
      return;
    } catch (error) {
      if (!(error instanceof CloudRefusal && error.status === 404)) throw error;
    }
  }
  if (!isUnsure && madeAt === null) return;
  const late = (await client.list()).find(({ id }) => id === ref.id);
  if (late === undefined) throw new CloudTrouble(`${unstarted} Vercel may still make it.`);
  await client.remove(ref, late.madeAt);
}

export async function addCopy(
  client: CloudClient,
  { repository, agent, size, quiet, setup }: NewCopy,
  free: boolean,
  kit: Kit,
): Promise<CloudCopy> {
  const before = await client.list();
  const { region } = baseIn(before, agent);
  const problem = roomProblem(before, repository);
  if (problem !== undefined) throw refused(problem);
  const ref = { kind: "project", id: randomUUID() } as const;
  let isUnsure = false;
  let madeAt: number | null = null;
  try {
    const forking = client.fork(
      base,
      ref,
      { repository, agent, quiet, keep: false, unpushed: unknownWork },
      {
        ...{ size, region, limitMs: free ? hobbyLimitMs : leaseMs },
        network: { kind: "listed", hosts: [] },
      },
    );
    const copy = await forking.catch((error: unknown) => {
      isUnsure = !(error instanceof CloudTrouble) && mayStillLand(error);
      throw error;
    });
    madeAt = copy.madeAt;
    const others = (await client.list()).filter(({ id }) => id !== ref.id);
    if (roomProblem(others, repository) !== undefined) {
      throw refused("Another copy was made at the same time. Look at your list, then try again.");
    }
    await uploadKit(client, copy.session, kit);
    const call = { copy: ref.id, repository, setup };
    const { exitCode } = await callKit(client, copy.session, "prepare", call, prepareMs);
    if (exitCode !== 0) throw new CloudTrouble(`${unstarted} Try again.`);
    return copy;
  } catch (error) {
    if (error instanceof CloudRefusal && error.status < 500 && madeAt === null) {
      if (error.status === 429) throw error;
      throw new CloudTrouble(`${unstarted} Try again.`);
    }
    const trouble = error instanceof CloudTrouble ? error : undefined;
    if (trouble?.undone !== true) {
      await undo(client, ref, madeAt ?? trouble?.madeAt ?? null, isUnsure).catch(() => {
        throw new ActRefusal(
          "unconfirmed",
          `${unstarted} A part of it may be left in satellite-cloud on vercel.com.`,
        );
      });
    }
    if (error instanceof WebRefusal || error instanceof CloudTrouble) throw error;
    throw new CloudTrouble(`${unstarted} Try again.`);
  }
}
