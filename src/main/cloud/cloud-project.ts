import { z } from "zod";
import { CloudRefusal, type CloudSend } from "../../cloud/cloud-client.ts";
import { cloudProject } from "../../cloud/cloud-copy.ts";
import { BridgeFailure } from "../bridge/registry.ts";

const projectPath = `/v9/projects/${cloudProject}`;
const ssoProtection = { deploymentType: "all" } as const;
const project = z.object({
  name: z.literal(cloudProject),
  ssoProtection: z.object({ deploymentType: z.string() }).nullish(),
});

function isProtected(text: string): boolean {
  try {
    const answer = project.parse(JSON.parse(text));
    return answer.ssoProtection?.deploymentType === ssoProtection.deploymentType;
  } catch {
    return false;
  }
}

export async function ensureProject(send: CloudSend): Promise<void> {
  let found: string;
  try {
    found = await send({ method: "GET", path: projectPath });
  } catch (error) {
    if (!(error instanceof CloudRefusal) || error.status !== 404) throw error;
    const body = { name: cloudProject, ssoProtection };
    found = await send({ method: "POST", path: "/v11/projects", body });
  }
  if (isProtected(found)) return;
  if (isProtected(await send({ method: "PATCH", path: projectPath, body: { ssoProtection } })))
    return;
  throw new BridgeFailure(
    "failed",
    `Vercel didn't put ${cloudProject} behind your Vercel login, so Satellite stopped there.`,
  );
}
