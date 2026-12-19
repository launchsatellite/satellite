import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";
import type { CloudSend } from "../../cloud/cloud-client.ts";
import { vercelId } from "../../cloud/cloud-copy.ts";
import type { CloudTeam, CloudWeb } from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { BridgeFailure } from "../bridge/registry.ts";
import {
  addressesOf,
  ensureProject,
  findProject,
  isOpened,
  isProtected,
  type CloudProject,
} from "./cloud-project.ts";
import type { Vercel } from "./vercel-command.ts";

export interface WebParts {
  readonly folder: string;
  readonly isGuarded: (host: string) => Promise<boolean>;
}
type Plan = CloudTeam["plan"];

const deployMs = 5 * 60_000;
const configFile = "config.json";
const config = z.looseObject({
  schedules: z.object({ renew: z.looseObject({ schedule: z.string() }) }),
});
const deployments = z.object({
  deployments: z
    .array(
      z.object({
        uid: vercelId,
        meta: z.record(z.string(), z.string()).nullish().catch(null),
      }),
    )
    .max(20),
});
const reason = /^Error: (.{1,200})$/m;
const opened =
  "Something on satellite-cloud opens it without your Vercel login, such as a share link, a bypass key or an exception. Remove it on vercel.com under Deployment Protection, then deploy again.";
const unguarded =
  "The web app answered without your Vercel login, so Satellite removed it. Check Deployment Protection on vercel.com.";
const unchecked =
  "The web app is deployed, but Satellite couldn't check that your Vercel login guards it. Deploy again.";

async function filesIn(folder: string, inside = ""): Promise<string[]> {
  const entries = await readdir(join(folder, inside), { withFileTypes: true });
  const found = await Promise.all(
    entries.map(async (entry) => {
      const path = inside === "" ? entry.name : `${inside}/${entry.name}`;
      return entry.isDirectory() ? await filesIn(folder, path) : [path];
    }),
  );
  return found.flat().sort();
}

async function webBuild(
  folder: string,
  plan: Plan,
): Promise<{ files: ReadonlyMap<string, Buffer>; version: string }> {
  const files = new Map<string, Buffer>();
  const hash = createHash("sha256");
  for (const path of await filesIn(folder)) {
    let content = await readFile(join(folder, path));
    if (path === configFile) {
      const known = config.parse(JSON.parse(content.toString("utf8")));
      const often = plan === "pro" || plan === "enterprise";
      known.schedules.renew.schedule = often ? "*/5 * * * *" : "*/15 * * * *";
      content = Buffer.from(JSON.stringify(known));
    }
    files.set(path, content);
    hash.update(`${path}\0${String(content.length)}\0`).update(content);
  }
  return { files, version: hash.digest("hex") };
}

async function newest(send: CloudSend, { id }: CloudProject, count: number) {
  const query = { projectId: id, target: "production", limit: String(count) };
  const text = await send({ method: "GET", path: "/v6/deployments", query });
  const answer = deployments.safeParse(JSON.parse(text));
  if (answer.success) return answer.data.deployments;
  throw new BridgeFailure("failed", "Vercel answered with something Satellite can't read.");
}

async function removeDeployment(send: CloudSend, uid: string): Promise<void> {
  await send({ method: "DELETE", path: `/v13/deployments/${uid}` });
}

async function removeOlder(send: CloudSend, project: CloudProject): Promise<void> {
  const [, ...older] = await newest(send, project, 20);
  const ours = older.filter(({ meta }) => meta?.["satellite"] !== undefined);
  for (const { uid } of ours) await removeDeployment(send, uid);
}

export async function readWeb(
  send: CloudSend,
  project: CloudProject,
  plan: Plan,
  { folder }: WebParts,
): Promise<CloudWeb> {
  const [deployment] = await newest(send, project, 1);
  const [address] = addressesOf(project).toSorted((one, other) => one.length - other.length);
  if (deployment === undefined || address === undefined) return { state: "none" };
  const { version } = await webBuild(folder, plan);
  return {
    state: "ready",
    address: `https://${address}/`,
    current: deployment.meta?.["satellite"] === version,
    guarded: isProtected(project) && !(await isOpened(send, project)),
  };
}

async function upload(
  vercel: Vercel,
  project: string,
  { id, plan }: Pick<CloudTeam, "id" | "plan">,
  folder: string,
  signal: AbortSignal,
): Promise<void> {
  const { files, version } = await webBuild(folder, plan);
  const temp = await mkdtemp(join(tmpdir(), "satellite-web-"));
  try {
    for (const [path, content] of files) {
      const file = join(temp, ".vercel", "output", path);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, content);
    }
    const target = ["--project", project, "--scope", id, "--cwd", temp];
    const run = await vercel.run(
      ["deploy", "--prebuilt", "--prod", "--yes", ...target, "--meta", `satellite=${version}`],
      { timeoutMs: deployMs, signal },
    );
    if (run?.exitCode === 0) return;
    const said = visibleText(reason.exec(run?.stderr ?? "")?.[1] ?? "");
    throw new BridgeFailure(
      "failed",
      said === "" ? "Vercel didn't deploy the web app. Try again." : `Vercel refused that. ${said}`,
    );
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

export async function deployWeb(
  vercel: Vercel,
  send: CloudSend,
  team: Pick<CloudTeam, "id" | "plan">,
  parts: WebParts,
  signal: AbortSignal,
): Promise<CloudWeb> {
  const id = await ensureProject(send);
  const before = await findProject(send);
  if (before === undefined || (await isOpened(send, before))) {
    throw new BridgeFailure("refused", opened);
  }
  await upload(vercel, id, team, parts.folder, signal);
  const project = await findProject(send);
  if (project?.id !== id) throw new BridgeFailure("failed", unchecked);
  const hosts = addressesOf(project);
  const guards = await Promise.all(hosts.map(parts.isGuarded)).catch(() => undefined);
  if (guards === undefined || hosts.length === 0) throw new BridgeFailure("failed", unchecked);
  if (guards.includes(false) || !isProtected(project) || (await isOpened(send, project))) {
    const [deployment] = await newest(send, project, 1);
    if (deployment !== undefined) await removeDeployment(send, deployment.uid);
    throw new BridgeFailure("failed", unguarded);
  }
  await removeOlder(send, project).catch((error: unknown) => {
    console.error("Satellite could not remove an older web app", error);
  });
  return readWeb(send, project, team.plan, parts);
}
