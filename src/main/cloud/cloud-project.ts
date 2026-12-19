import { z } from "zod";
import { CloudRefusal, type CloudSend } from "../../cloud/cloud-client.ts";
import { cloudProject, vercelId } from "../../cloud/cloud-copy.ts";
import { BridgeFailure } from "../bridge/registry.ts";

const projectPath = `/v9/projects/${cloudProject}`;
const ssoProtection = { deploymentType: "all" } as const;
const project = z.object({
  id: vercelId,
  name: z.literal(cloudProject),
  ssoProtection: z.object({ deploymentType: z.string() }).nullish(),
});

function parsed(text: string): z.output<typeof project> {
  try {
    return project.parse(JSON.parse(text));
  } catch {
    throw new BridgeFailure("failed", "Vercel answered with something Satellite can't read.");
  }
}

export async function findProject(send: CloudSend): Promise<z.output<typeof project> | undefined> {
  try {
    return parsed(await send({ method: "GET", path: projectPath }));
  } catch (error) {
    if (error instanceof CloudRefusal && error.status === 404) return undefined;
    throw error;
  }
}

export async function ensureProject(send: CloudSend): Promise<string> {
  const isProtected = ({ ssoProtection: now }: z.output<typeof project>) =>
    now?.deploymentType === ssoProtection.deploymentType;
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
