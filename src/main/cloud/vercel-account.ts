import { createHash } from "node:crypto";
import { z } from "zod";
import {
  cloudLimits,
  cloudTeamId,
  type CloudAccount,
  type CloudTeam,
} from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import type { CloudSettings } from "./cloud-settings.ts";
import type { Vercel } from "./vercel-command.ts";

type Connected = Extract<CloudAccount, { state: "connected" }>;
type Member = z.output<typeof member>;

const nameChars = 100;
const membersLimit = 100;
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
  pagination: z.object({ count: z.number(), next: z.unknown() }).optional(),
  totalCount: z.int().optional().catch(undefined),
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
    throw new Error("Vercel answered with something Satellite can't read.");
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new Error("Vercel answered with something Satellite can't read.");
  return parsed.data;
}

function planOf(plan: string | undefined): CloudTeam["plan"] {
  return plan === "pro" || plan === "enterprise" ? plan : "hobby";
}

function teamName({ name, slug }: z.output<typeof team>): string {
  return shown(name ?? slug) || shown(slug);
}

function peopleOf(teamId: string, count: number, others: readonly Member[]): string {
  const ids = others.map(({ uid }) => uid).toSorted();
  return createHash("sha256")
    .update(JSON.stringify([teamId, count, ids]))
    .digest("hex");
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

export async function readAccount(
  sender: Vercel["sender"],
  settings: CloudSettings,
): Promise<Connected> {
  const send = sender(null);
  const limit = { limit: String(cloudLimits.teams) };
  const [me, all] = await Promise.all([
    send({ method: "GET", path: "/v2/user" }).then((text) => read(user, text).user),
    send({ method: "GET", path: "/v2/teams", query: limit }).then((text) => read(teams, text)),
  ]);
  const listed = all.teams.slice(0, cloudLimits.teams);
  const wanted = settings.team ?? me.defaultTeamId;
  const chosen = listed.find(({ id }) => id === wanted);
  const connected = {
    state: "connected" as const,
    account: shown(me.username),
    teams: listed.map((one) => ({ id: one.id, name: teamName(one) })),
  };
  if (chosen === undefined) return { ...connected, team: null };
  const answer = await sender(chosen.id)({
    method: "GET",
    path: `/v3/teams/${chosen.id}/members`,
    query: { limit: String(membersLimit) },
  });
  const { members: everyone, totalCount } = read(members, answer);
  if (!everyone.some(({ uid }) => uid === me.id)) {
    throw new Error("Vercel didn't say who is on that team.");
  }
  const others = everyone.filter(({ uid }) => uid !== me.id);
  const count = Math.max(others.length, (totalCount ?? 0) - 1);
  const people = peopleOf(chosen.id, count, others);
  const named = others.slice(0, cloudLimits.named).map(memberName);
  return {
    ...connected,
    team: {
      id: chosen.id,
      name: teamName(chosen),
      plan: planOf(chosen.billing?.plan),
      others: named,
      more: count - named.length,
      people,
      trusted: people === settings.people,
    },
  };
}
