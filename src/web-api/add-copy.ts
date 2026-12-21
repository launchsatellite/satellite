import { randomUUID } from "node:crypto";
import { CloudRefusal, CloudTrouble, type CloudClient } from "../cloud/cloud-client.ts";
import type { CloudCopy } from "../cloud/cloud-copy.ts";
import { ActRefusal } from "../cloud/copy-acts.ts";
import {
  forkCopy,
  mayStillLand,
  partLeft,
  startCopy,
  undoCopy,
  unstarted,
  type NewCopy,
} from "../cloud/copy-make.ts";
import type { Kit } from "../cloud/kit-upload.ts";
import { WebRefusal } from "./guard.ts";

const copiesLimit = 20;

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

export async function addCopy(
  client: CloudClient,
  asked: NewCopy & { readonly repository: string },
  free: boolean,
  kit: Kit,
): Promise<CloudCopy> {
  const { repository, agent } = asked;
  const before = await client.list();
  const { region } = baseIn(before, agent);
  const problem = roomProblem(before, repository);
  if (problem !== undefined) throw refused(problem);
  const ref = { kind: "project", id: randomUUID() } as const;
  let isUnsure = false;
  let madeAt: number | null = null;
  try {
    const copy = await forkCopy(client, ref, asked, region, free).catch((error: unknown) => {
      isUnsure = mayStillLand(error);
      throw error;
    });
    madeAt = copy.madeAt;
    const others = (await client.list()).filter(({ id }) => id !== ref.id);
    if (roomProblem(others, repository) !== undefined) {
      throw refused("Another copy was made at the same time. Look at your list, then try again.");
    }
    await startCopy(client, copy, asked, kit);
    return copy;
  } catch (error) {
    if (error instanceof CloudRefusal && error.status < 500 && madeAt === null) {
      if (error.status === 429) throw error;
      throw new CloudTrouble(unstarted);
    }
    const trouble = error instanceof CloudTrouble ? error : undefined;
    if (trouble?.undone !== true) {
      const madeBy = madeAt ?? trouble?.madeAt ?? null;
      await undoCopy(client, ref, madeBy, isUnsure).catch(() => {
        const told = trouble !== undefined && trouble.message !== unstarted;
        throw new ActRefusal(
          "unconfirmed",
          told ? trouble.message : `The new copy didn't start. ${partLeft}`,
        );
      });
    }
    if (error instanceof WebRefusal || error instanceof CloudTrouble) throw error;
    throw new CloudTrouble(unstarted);
  }
}
