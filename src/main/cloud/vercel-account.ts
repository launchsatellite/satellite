import { createHash } from "node:crypto";
import { z } from "zod";
import { CloudRefusal, type CloudSend } from "../../cloud/cloud-client.ts";
import {
  cloudLimits,
  cloudTeamId,
  type CloudAccount,
  type CloudTeam,
} from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import type { CloudSettings } from "./cloud-settings.ts";
import type { VercelRuns } from "./vercel-command.ts";

type Connected = Extract<CloudAccount, { state: "connected" }>;
type Member = z.output<typeof member>;

const plans = ["hobby", "pro", "enterprise"] as const;
const nameChars = 100;
const membersLimit = 100;
const memberPages = 10;
const user = z.object({
  user: z.object({
    id: z.string().min(1),
    username: z.string().min(1),
    defaultTeamId: cloudTeamId.nullable().optional().catch(undefined),
  }),
});
const team = z.object({
  id: cloudTeamId,
  name: z.string().nullable().optional(),
  slug: z.string().min(1),
  billing: z.object({ plan: z.string() }).nullable().optional().catch(undefined),
});
const teams = z.object({ teams: z.array(team) });
const member = z.object({
  uid: z.string(),
  username: z.string(),
  name: z.string().nullable().optional(),
});
const members = z.object({
  members: z.array(member),
  totalCount: z.int().optional(),
  pagination: z
    .object({ hasNext: z.boolean().optional(), next: z.number().nullable().optional() })
    .optional(),
});
const signedIn = z.object({ loggedIn: z.boolean().optional(), username: z.string().optional() });
export const deviceCode =
  /https:\/\/vercel\.com\/oauth\/device\?user_code=([A-Z0-9]{4}-[A-Z0-9]{4})/;

function shown(text: string): string {
  return visibleText(text).slice(0, nameChars);
}

function read<T>(schema: z.ZodType<T>, text: string): T {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new BridgeFailure("failed", "Vercel answered with something Satellite can't read.");
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success)
    throw new BridgeFailure("failed", "Vercel answered with something Satellite can't read.");
  return parsed.data;
}

function planOf(plan: string | undefined): CloudTeam["plan"] {
  return plans.find((known) => known === plan) ?? null;
}

function teamName({ name, slug }: z.output<typeof team>): string {
  return shown(name ?? slug) || shown(slug);
}

function peopleOf(teamId: string, others: readonly Member[]): string {
  const ids = others.map(({ uid }) => uid).toSorted();
  return createHash("sha256")
    .update(JSON.stringify([teamId, ids]))
    .digest("hex");
}

async function readMembers(
  send: CloudSend,
  teamId: string,
  signal: AbortSignal,
): Promise<{ everyone: Member[]; total: number }> {
  const found = new Map<string, Member>();
  let reported = 0;
  let until: number | null | undefined;
  let more = true;
  for (let page = 0; more && until !== null && page < memberPages; page += 1) {
    const query = {
      limit: String(membersLimit),
      ...(until === undefined ? {} : { until: String(until) }),
    };
    const path = `/v3/teams/${teamId}/members`;
    const answer = read(members, await send({ method: "GET", path, query, signal }));
    for (const one of answer.members) found.set(one.uid, one);
    reported = Math.max(reported, answer.totalCount ?? 0);
    until = answer.pagination?.next ?? null;
    const unsure = answer.totalCount === undefined && answer.members.length >= membersLimit;
    more = answer.pagination?.hasNext ?? (until !== null || unsure);
  }
  return {
    everyone: [...found.values()],
    total: Math.max(reported, found.size + (more ? 1 : 0)),
  };
}

function memberName({ name, username }: Member): string {
  return shown(name ?? username) || shown(username) || "Someone";
}

export function deviceAddress(code: string): string {
  return `https://vercel.com/oauth/device?user_code=${code}`;
}

export function isSignedIn(text: string): boolean {
  const { loggedIn, username } = read(signedIn, text);
  return loggedIn ?? username !== undefined;
}

async function readTeam(
  send: CloudSend,
  chosen: z.output<typeof team>,
  me: string,
  settings: CloudSettings,
  signal: AbortSignal,
): Promise<CloudTeam> {
  const { everyone, total } = await readMembers(send, chosen.id, signal);
  if (!everyone.some(({ uid }) => uid === me)) {
    throw new BridgeFailure("failed", "Vercel didn't say who is on that team.");
  }
  const others = everyone.filter(({ uid }) => uid !== me);
  const count = Math.max(others.length, total - 1);
  const people = count === others.length ? peopleOf(chosen.id, others) : null;
  const named = others.slice(0, cloudLimits.named).map(memberName);
  return {
    id: chosen.id,
    name: teamName(chosen),
    plan: planOf(chosen.billing?.plan),
    others: named,
    more: count - named.length,
    people,
    trusted: people !== null && people === settings.people,
  };
}

export async function readAccount(
  vercel: VercelRuns,
  settings: CloudSettings,
  signal: AbortSignal,
): Promise<Connected> {
  const send = vercel.sender(null);
  const query = { limit: String(cloudLimits.teams) };
  const [me, all] = await Promise.all([
    send({ method: "GET", path: "/v2/user", signal }).then((text) => read(user, text).user),
    send({ method: "GET", path: "/v2/teams", query, signal }).then((text) => read(teams, text)),
  ]);
  const listed = all.teams.slice(0, cloudLimits.teams);
  const wanted = settings.team ?? me.defaultTeamId;
  const chosen = listed.find(({ id }) => id === wanted);
  const connected = {
    state: "connected" as const,
    account: shown(me.username),
    teams: listed.map((one) => ({ id: one.id, name: teamName(one) })),
    problem: null,
  };
  if (chosen === undefined) return { ...connected, team: null };
  try {
    const found = await readTeam(vercel.sender(chosen.id), chosen, me.id, settings, signal);
    return { ...connected, team: found };
  } catch (error) {
    if (error instanceof CloudRefusal && error.status === 401) throw error;
    const problem = `Satellite couldn't read who is on ${teamName(chosen)}. Pick another team, or open Settings again.`;
    return { ...connected, team: null, problem };
  }
}
