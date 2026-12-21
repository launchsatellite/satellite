import { z } from "zod";
import { agentId, agentKey, type AgentId, type AgentKey } from "../shared/bridge-contract.ts";
import type { CloudNetwork } from "../shared/cloud-choices.ts";
import { inDeck } from "../shared/deck.ts";
import { githubRepository } from "../shared/extensions/official.ts";
import { visibleText } from "../shared/visible-text.ts";
import { networkOf } from "./network.ts";

export type CopyKind = "project" | "deck" | "base";
export type CopyState = "on" | "waking" | "stopping" | "asleep" | "failed";
export type QuietTime = z.output<typeof quietTime>;
export type CopySize = z.output<typeof copySize>;
export interface CopyRef {
  readonly kind: CopyKind;
  readonly id: string;
}
export type InstalledAgents = Readonly<Partial<Record<AgentId, string>>>;
export interface CopyChoices {
  readonly repository: string | null;
  readonly agent: AgentKey;
  readonly quiet: QuietTime;
  readonly keep: boolean;
  readonly unpushed: string;
  readonly installed?: InstalledAgents;
}
export interface CloudCopy extends CopyRef, CopyChoices {
  readonly installed: InstalledAgents;
  readonly state: CopyState;
  readonly session: string;
  readonly size: number;
  readonly region: string;
  readonly network: CloudNetwork;
  readonly confined: boolean;
  readonly changedAt: number;
  readonly madeAt: number;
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
const restChars = 12;
export const unknownWork = "?";
const nothingLeft = "-";
const agentVersion = z.string().regex(/^[0-9][0-9A-Za-z.+-]{0,39}$/);
const regionName = z.string().regex(/^[a-z]{3}[0-9]{1,2}$/);
const states: ReadonlyMap<string, CopyState> = new Map([
  ["pending", "waking"],
  ["running", "on"],
  ["stopping", "stopping"],
  ["snapshotting", "stopping"],
  ["stopped", "asleep"],
  ["aborted", "asleep"],
  ["failed", "failed"],
]);
export const vercelId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/);
export const sandboxRecord = z.object({
  name: z.string().max(256),
  status: z.string().max(64),
  currentSessionId: vercelId,
  createdAt: z.number(),
  statusUpdatedAt: z.number().optional().catch(undefined),
  snapshotExpiration: z.number().optional().catch(undefined),
  currentSnapshotId: vercelId.optional().catch(undefined),
  timeout: z.number().optional().catch(undefined),
  vcpus: z.number().optional().catch(undefined),
  region: regionName.optional().catch(undefined),
  networkPolicy: z.unknown().optional(),
  tags: z.record(z.string(), z.string().catch("")).optional().catch(undefined),
});

function installedTag(installed: InstalledAgents): string {
  return agentId.options
    .flatMap((agent) => {
      const version = agentVersion.safeParse(installed[agent]);
      return version.success ? [`${agent}=${version.data}`] : [];
    })
    .join(" ");
}

function installedOf(tag: string): InstalledAgents {
  return Object.fromEntries(
    tag.split(" ").flatMap((part) => {
      const [name, value] = part.split("=");
      const agent = agentId.safeParse(name);
      const version = agentVersion.safeParse(value);
      return agent.success && version.success ? [[agent.data, version.data]] : [];
    }),
  );
}

function refOf(name: string): CopyRef | undefined {
  if (!name.startsWith(namePrefix)) return undefined;
  const id = name.slice(namePrefix.length);
  if (id === baseId) return { kind: "base", id };
  if (id === deckId) return { kind: "deck", id };
  const isProject = z.uuid().safeParse(id).success && !inDeck(id.toLowerCase());
  return isProject ? { kind: "project", id } : undefined;
}

function isMark(name: string): boolean {
  return name === nothingLeft || name === unknownWork || name.startsWith("~");
}

export function unpushedTag(
  work: { readonly names: readonly string[]; readonly more: number } | null,
): string {
  if (work === null) return unknownWork;
  const kept: string[] = [];
  let left = unpushedChars - restChars - `${unknownWork} `.length;
  for (const each of work.names) {
    const name = isMark(each) ? `folder${each}` : each;
    if (name.length + 1 > left) break;
    kept.push(name);
    left -= name.length + 1;
  }
  const rest = work.names.length - kept.length + work.more;
  return [...kept, ...(rest === 0 ? [] : [`~${String(rest)}`])].join(" ");
}

export function unpushedSoFar(noted: string): string {
  if (noted.split(" ").includes(unknownWork)) return noted;
  return `${unknownWork} ${noted}`.trim().slice(0, unpushedChars);
}

export function copyName({ kind, id }: CopyRef): string {
  const name = `${namePrefix}${id}`;
  if (refOf(name)?.kind !== kind) throw new Error("That isn't a sandbox Satellite made.");
  return name;
}

export function copyTags(
  { kind }: CopyRef,
  choices: CopyChoices,
  network: CloudNetwork,
): Record<string, string> {
  const agents = installedTag(choices.installed ?? {});
  return {
    satellite: kind,
    settings: [choices.agent, choices.quiet, choices.keep ? "keep" : "expire", network.kind].join(
      " ",
    ),
    ...(choices.repository === null ? {} : { repository: choices.repository }),
    ...(kind === "base"
      ? {}
      : { unpushed: choices.unpushed.slice(0, unpushedChars) || nothingLeft }),
    ...(agents === "" ? {} : { agents }),
  };
}

function unpushedOf({ kind }: CopyRef, tag: string | undefined): string {
  if (kind === "base" || tag === nothingLeft) return "";
  return visibleText(tag ?? "").slice(0, unpushedChars) || unknownWork;
}

export function copyOf(record: z.output<typeof sandboxRecord>): CloudCopy | undefined {
  const ref = refOf(record.name);
  const tags = record.tags ?? {};
  if (ref === undefined || tags["satellite"] !== ref.kind) return undefined;
  const [agent, quiet, keep, network] = (tags["settings"] ?? "").split(" ");
  const repository = githubRepository.safeParse(tags["repository"]);
  const state = states.get(record.status) ?? "on";
  const changedAt = record.statusUpdatedAt ?? record.createdAt;
  const unused = record.snapshotExpiration ?? 0;
  return {
    ...ref,
    repository: repository.success ? repository.data : null,
    agent: agentKey.catch("claude").parse(agent),
    quiet: quietTime.catch("30m").parse(quiet),
    keep: keep === "keep",
    unpushed: unpushedOf(ref, tags["unpushed"]),
    installed: installedOf(tags["agents"] ?? ""),
    state,
    session: record.currentSessionId,
    size: record.vcpus ?? 2,
    region: record.region ?? "iad1",
    network: networkOf(record.networkPolicy),
    confined: network !== "anywhere",
    changedAt,
    madeAt: record.createdAt,
    limitMs: record.timeout ?? 5 * minuteMs,
    deletedAt: state === "asleep" && unused > 0 ? changedAt + unused : null,
    saved: record.currentSnapshotId ?? null,
  };
}
