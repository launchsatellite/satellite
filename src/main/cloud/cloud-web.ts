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
const removed = "so Satellite removed it. Check Deployment Protection on vercel.com.";
const stillUp =
  "The web app may be open without your Vercel login, and Satellite couldn't remove it. Delete its deployments in satellite-cloud on vercel.com.";
const olderUp = "The web app is on, but an older version is still up. Update it again.";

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

async function deployed(send: CloudSend, { id }: CloudProject) {
  const query = { projectId: id, target: "production", limit: "20" };
  const text = await send({ method: "GET", path: "/v6/deployments", query });
  const answer = deployments.safeParse(JSON.parse(text));
  if (answer.success) return answer.data.deployments;
  throw new BridgeFailure("failed", "Vercel answered with something Satellite can't read.");
}

async function removeOurs(
  send: CloudSend,
  project: CloudProject,
  kept: string | undefined,
  problem: string,
): Promise<void> {
  try {
    const ours = (await deployed(send, project)).filter(
      ({ uid, meta }) => uid !== kept && meta?.["satellite"] !== undefined,
    );
    const gone = await Promise.allSettled(
      ours.map(({ uid }) => send({ method: "DELETE", path: `/v13/deployments/${uid}` })),
    );
    const failed = gone.find((one) => one.status === "rejected");
    if (failed !== undefined) throw failed.reason;
  } catch (error) {
    console.error("Satellite could not remove a web app", error);
    throw new BridgeFailure("failed", problem);
  }
}

async function guardOf(
  send: CloudSend,
  project: CloudProject,
  { isGuarded }: WebParts,
): Promise<"guarded" | "open" | "unknown"> {
  if (!isProtected(project) || (await isOpened(send, project))) return "open";
  const hosts = addressesOf(project);
  const answers = await Promise.allSettled(hosts.map(isGuarded));
  if (answers.some((one) => one.status === "fulfilled" && !one.value)) return "open";
  const proven = hosts.length > 0 && answers.every(({ status }) => status === "fulfilled");
  return proven ? "guarded" : "unknown";
}

export async function readWeb(
  send: CloudSend,
  project: CloudProject,
  plan: Plan,
  parts: WebParts,
): Promise<CloudWeb> {
  const all = await deployed(send, project);
  const running = all.find(({ uid }) => uid === project.targets?.production?.id);
  const [address] = addressesOf(project).toSorted((one, other) => one.length - other.length);
  if (running === undefined || address === undefined) return { state: "none" };
  const guard = await guardOf(send, project, parts);
  if (guard === "unknown") {
    throw new BridgeFailure(
      "failed",
      "Satellite couldn't check that your Vercel login guards the web app.",
    );
  }
  const { version } = await webBuild(parts.folder, plan);
  const older = all.some(({ uid, meta }) => uid !== running.uid && meta?.["satellite"]);
  return {
    state: "ready",
    address: `https://${address}/`,
    current: running.meta?.["satellite"] === version && !older,
    guarded: guard === "guarded",
  };
}

async function upload(
  vercel: Vercel,
  project: string,
  { id, plan }: Pick<CloudTeam, "id" | "plan">,
  folder: string,
  signal: AbortSignal,
): Promise<string> {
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
    if (run?.exitCode === 0) return version;
    const said = visibleText(reason.exec(run?.stderr ?? "")?.[1] ?? "");
    throw new BridgeFailure(
      "failed",
      said === "" ? "Vercel didn't deploy the web app. Try again." : `Vercel refused that. ${said}`,
    );
  } finally {
    await rm(temp, { recursive: true, force: true, maxRetries: 5 }).catch((error: unknown) => {
      console.error("Satellite could not remove a temporary folder", error);
    });
  }
}

export async function deployWeb(
  vercel: Vercel,
  send: CloudSend,
  team: Pick<CloudTeam, "id" | "plan">,
  parts: WebParts,
  signal: AbortSignal,
): Promise<CloudWeb> {
  await ensureProject(send);
  const before = await findProject(send);
  if (before === undefined || (await isOpened(send, before))) {
    throw new BridgeFailure("refused", opened);
  }
  const version = await upload(vercel, before.id, team, parts.folder, signal);
  const project = (await findProject(send).catch(() => undefined)) ?? before;
  const [guard, all] = await Promise.all([
    guardOf(send, project, parts),
    deployed(send, project),
  ]).catch(() => ["unknown", []] as const);
  const running = all.find(({ uid }) => uid === project.targets?.production?.id);
  if (guard !== "guarded" || running?.meta?.["satellite"] !== version) {
    await removeOurs(send, project, undefined, stillUp);
    const why =
      guard === "open"
        ? "The web app could be opened without your Vercel login"
        : "Satellite couldn't check that your Vercel login guards the web app";
    throw new BridgeFailure("failed", `${why}, ${removed}`);
  }
  await removeOurs(send, project, running.uid, olderUp);
  return readWeb(send, project, team.plan, parts);
}
