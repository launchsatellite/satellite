import { z } from "zod";
import { agentKey, type AgentKey } from "../shared/bridge-contract.ts";
import { githubRepository } from "../shared/extensions/official.ts";
import { visibleText } from "../shared/visible-text.ts";
import { networkOf, type CloudNetwork } from "./network.ts";

export type CopyKind = "project" | "deck" | "base";
export type CopyState = "on" | "waking" | "stopping" | "asleep" | "failed";
export type QuietTime = z.output<typeof quietTime>;
export type CopySize = z.output<typeof copySize>;
export interface CopyRef {
  readonly kind: CopyKind;
  readonly id: string;
}
export interface CopyChoices {
  readonly repository: string | null;
  readonly agent: AgentKey;
  readonly quiet: QuietTime;
  readonly keep: boolean;
  readonly unpushed: string;
}
export interface CloudCopy extends CopyRef, CopyChoices {
  readonly state: CopyState;
  readonly session: string;
  readonly size: number;
  readonly region: string;
  readonly network: CloudNetwork;
  readonly changedAt: number;
  readonly limitMs: number;
  readonly deletedAt: number | null;
  readonly saved: string | null;
}

export const cloudProject = "satellite-cloud";
export const baseId = "base";
export const deckId = "deck";
export const minuteMs = 60_000;
export const unusedMs = 30 * 24 * 60 * minuteMs;
export const quietTime = z.enum(["15m", "30m", "2h"]);
export const copySize = z.union([z.literal(2), z.literal(4), z.literal(8)]);
export const quietMs: Readonly<Record<QuietTime, number>> = {
  "15m": 15 * minuteMs,
  "30m": 30 * minuteMs,
  "2h": 120 * minuteMs,
};

const namePrefix = "satellite-";
const unpushedChars = 200;
const vercelId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const regionName = z.string().regex(/^[a-z]{3}[0-9]{1,2}$/);
const states = {
  pending: "waking",
  running: "on",
  stopping: "stopping",
  snapshotting: "stopping",
  stopped: "asleep",
  aborted: "asleep",
  failed: "failed",
} as const;
export const sandboxRecord = z.object({
  name: z.string().max(256),
  status: z.enum([
    "pending",
    "running",
    "stopping",
    "snapshotting",
    "stopped",
    "aborted",
    "failed",
  ]),
  currentSessionId: vercelId,
  createdAt: z.number(),
  statusUpdatedAt: z.number().optional(),
  snapshotExpiration: z.number().optional(),
  currentSnapshotId: vercelId.optional(),
  timeout: z.number().optional(),
  vcpus: z.number().optional(),
  region: regionName.optional(),
  networkPolicy: z.unknown().optional(),
  tags: z.record(z.string(), z.string()).optional(),
});

function refOf(name: string): CopyRef | undefined {
  if (!name.startsWith(namePrefix)) return undefined;
  const id = name.slice(namePrefix.length);
  if (id === baseId) return { kind: "base", id };
  if (id === deckId) return { kind: "deck", id };
  return z.uuid().safeParse(id).success ? { kind: "project", id } : undefined;
}

export function copyName({ kind, id }: CopyRef): string {
  const name = `${namePrefix}${id}`;
  if (refOf(name)?.kind !== kind) throw new Error("That isn't a sandbox Satellite made.");
  return name;
}

export function copyTags({ kind }: CopyRef, choices: CopyChoices): Record<string, string> {
  return {
    satellite: kind,
    settings: [choices.agent, choices.quiet, choices.keep ? "keep" : "expire"].join(" "),
    ...(choices.repository === null ? {} : { repository: choices.repository }),
    ...(choices.unpushed === "" ? {} : { unpushed: choices.unpushed.slice(0, unpushedChars) }),
  };
}

export function copyOf(record: z.output<typeof sandboxRecord>): CloudCopy | undefined {
  const ref = refOf(record.name);
  const tags = record.tags ?? {};
  if (ref === undefined || tags["satellite"] !== ref.kind) return undefined;
  const [agent, quiet, keep] = (tags["settings"] ?? "").split(" ");
  const repository = githubRepository.safeParse(tags["repository"]);
  const changedAt = record.statusUpdatedAt ?? record.createdAt;
  const unused = record.snapshotExpiration ?? 0;
  if (ref.kind === "project" && !repository.success) return undefined;
  return {
    ...ref,
    repository: repository.success ? repository.data : null,
    agent: agentKey.catch("claude").parse(agent),
    quiet: quietTime.catch("30m").parse(quiet),
    keep: keep === "keep",
    unpushed: visibleText((tags["unpushed"] ?? "").slice(0, unpushedChars)),
    state: states[record.status],
    session: record.currentSessionId,
    size: record.vcpus ?? 2,
    region: record.region ?? "iad1",
    network: networkOf(record.networkPolicy),
    changedAt,
    limitMs: record.timeout ?? 5 * minuteMs,
    deletedAt: states[record.status] === "asleep" && unused > 0 ? changedAt + unused : null,
    saved: record.currentSnapshotId ?? null,
  };
}
