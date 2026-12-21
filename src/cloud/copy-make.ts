import { setTimeout as delay } from "node:timers/promises";
import type { AgentId } from "../shared/bridge-contract.ts";
import type { CloudNetwork } from "../shared/cloud-choices.ts";
import { CloudRefusal, CloudTrouble, type CloudClient } from "./cloud-client.ts";
import {
  baseId,
  deckId,
  unknownWork,
  type CloudCopy,
  type CopyRef,
  type CopySize,
  type QuietTime,
} from "./cloud-copy.ts";
import { leaseMs } from "./copy-renewal.ts";
import { hobbyLimitMs } from "./copy-view.ts";
import { callKit, uploadKit, type Kit } from "./kit-upload.ts";

export interface NewCopy {
  readonly repository: string | null;
  readonly agent: AgentId;
  readonly size: CopySize;
  readonly quiet: QuietTime;
  readonly setup: string;
}

const base = { kind: "base", id: baseId } as const;
export const prepareMs = 30_000;
export const lateMs = 4000;
export const deckChoices: NewCopy = {
  repository: null,
  agent: "claude",
  size: 2,
  quiet: "30m",
  setup: "",
};
export const deckCall = { copy: deckId, repository: null, setup: "" } as const;
export const newNetwork: CloudNetwork = { kind: "listed", hosts: [] };
export const hasDeck = "The Deck already has a cloud copy.";
export const unstarted = "The new copy didn't start. Try again.";
export const partLeft = "A part of it may be left in satellite-cloud on vercel.com.";

export function forkCopy(
  client: CloudClient,
  ref: CopyRef,
  { repository, agent, size, quiet }: NewCopy,
  region: string,
  free: boolean,
): Promise<CloudCopy> {
  const kept =
    ref.kind === "deck" ? { keep: true, unpushed: "" } : { keep: false, unpushed: unknownWork };
  return client.fork(
    base,
    ref,
    { repository, agent, quiet, ...kept },
    {
      ...{ size, region, limitMs: free ? hobbyLimitMs : leaseMs },
      network: newNetwork,
    },
  );
}

export function mayStillLand(error: unknown): boolean {
  if (error instanceof CloudTrouble) return false;
  return !(error instanceof CloudRefusal && error.status >= 400 && error.status < 500);
}

export async function startCopy(
  client: CloudClient,
  { id, session }: CloudCopy,
  { repository, setup }: NewCopy,
  kit: Kit,
): Promise<void> {
  await uploadKit(client, session, kit);
  const call = { copy: id, repository, setup };
  const { exitCode } = await callKit(client, session, "prepare", call, prepareMs);
  if (exitCode !== 0) throw new CloudTrouble(unstarted);
}

export async function undoCopy(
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
  if ((!isUnsure && madeAt === null) || ref.kind === "deck") return;
  const late = (await client.list()).find(({ id }) => id === ref.id);
  if (late === undefined) {
    if (isUnsure) throw new CloudTrouble(partLeft);
    return;
  }
  if (madeAt !== null && late.madeAt !== madeAt) throw new CloudTrouble(partLeft);
  await client.remove(ref, late.madeAt);
}
