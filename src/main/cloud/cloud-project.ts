import { z } from "zod";
import { CloudRefusal, type CloudSend } from "../../cloud/cloud-client.ts";
import { cloudProject, vercelId } from "../../cloud/cloud-copy.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";

const projectPath = `/v9/projects/${cloudProject}`;
const ssoProtection = { deploymentType: "all" } as const;
const hostName = z
  .string()
  .max(253)
  .regex(/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,63}$/);
const project = z.object({
  id: vercelId,
  name: z.literal(cloudProject),
  ssoProtection: z.object({ deploymentType: z.string() }).nullish(),
  protectionBypass: z.record(z.string(), z.unknown()).nullish(),
  trustedSources: z.record(z.string(), z.unknown()).nullish(),
  optionsAllowlist: z.unknown().optional(),
  passwordProtection: z.unknown().optional(),
  trustedIps: z.object({ protectionMode: z.string().optional() }).nullish(),
  targets: z
    .object({
      production: z
        .object({
          alias: z.array(hostName).max(50).nullish(),
          url: hostName.nullish(),
          id: vercelId.nullish(),
        })
        .nullish(),
    })
    .nullish(),
});
const addresses = z.object({
  aliases: z
    .array(
      z.object({
        protectionBypass: z
          .record(z.string(), z.object({ access: z.string().optional() }))
          .nullish(),
      }),
    )
    .max(100),
  pagination: z.object({ next: z.number().nullish() }).nullish(),
});
export type CloudProject = z.output<typeof project>;

export function isProtected({ ssoProtection: now }: CloudProject): boolean {
  return now?.deploymentType === ssoProtection.deploymentType;
}

function holds(value: unknown): boolean {
  return typeof value === "object" && value !== null
    ? Object.keys(value).length > 0
    : value !== undefined && value !== null;
}

function trustsOthers({ id, trustedSources }: CloudProject): boolean {
  return Object.entries(trustedSources ?? {}).some(([kind, value]) => {
    if (kind === "enableVercelCiSameRepository") return false;
    if (kind !== "projects" || typeof value !== "object" || value === null) return holds(value);
    return Object.keys(value).some((other) => other !== id);
  });
}

export async function isOpened(send: CloudSend, project: CloudProject): Promise<boolean> {
  const { protectionBypass, optionsAllowlist, passwordProtection, trustedIps } = project;
  if (trustedIps?.protectionMode === "exclusive") return true;
  const ways = [protectionBypass, optionsAllowlist, passwordProtection];
  if (ways.some(holds) || trustsOthers(project)) return true;
  const query = { projectId: project.id, limit: "100" };
  const answer = addresses.parse(
    JSON.parse(await send({ method: "GET", path: "/v4/aliases", query })),
  );
  if (answer.pagination?.next != null) return true;
  return answer.aliases.some(({ protectionBypass: keys }) =>
    Object.values(keys ?? {}).some(({ access }) => access !== "requested"),
  );
}

export function addressesOf({ targets }: CloudProject): string[] {
  const { alias, url } = targets?.production ?? {};
  return [...new Set([...(alias ?? []), ...(url == null ? [] : [url])])];
}

function parsed(text: string): CloudProject {
  try {
    return project.parse(JSON.parse(text));
  } catch {
    throw new BridgeFailure("failed", "Vercel answered with something Satellite can't read.");
  }
}

export async function findProject(send: CloudSend): Promise<CloudProject | undefined> {
  try {
    return parsed(await send({ method: "GET", path: projectPath }));
  } catch (error) {
    if (error instanceof CloudRefusal && error.status === 404) return undefined;
    throw error;
  }
}

export async function ensureProject(send: CloudSend): Promise<string> {
  const body = { name: cloudProject, ssoProtection };
  const found =
    (await findProject(send)) ??
    parsed(await send({ method: "POST", path: "/v11/projects", body }));
  if (isProtected(found)) return found.id;
  const path = `/v9/projects/${found.id}`;
  const changed = parsed(await send({ method: "PATCH", path, body: { ssoProtection } }));
  if (changed.id === found.id && isProtected(changed)) return found.id;
  throw new BridgeFailure(
    "failed",
    `Vercel didn't put ${cloudProject} behind your Vercel login, so Satellite stopped there.`,
  );
}
