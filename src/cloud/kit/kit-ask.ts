import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { createChanges } from "../../main/changes/changes-handlers.ts";
import { createRouter, type BridgeOwner } from "../../main/bridge/registry.ts";
import { createFiles } from "../../main/files/files-handlers.ts";
import { createProcesses } from "../../main/processes/processes-handlers.ts";
import { createPullRequests, knownBase } from "../../main/pull-request/pull-request-reads.ts";
import { bridgeRequests, type PullRequestAnswer } from "../../shared/bridge-contract.ts";
import type { KitCall } from "../kit-calls.ts";
import { dropFolder, kitHome, readJson, writeJson } from "./kit-folders.ts";
import { kitStore, readRecord, storedProject } from "./kit-project.ts";
import { sessionRoots } from "./kit-sessions.ts";

const baseShape = z.strictObject({ branch: z.string(), base: z.string() }).nullable();
const owner: BridgeOwner = { id: 1, emit: () => undefined, onGone: () => undefined };

export async function ask(call: KitCall<"ask">): Promise<unknown> {
  const scratch = await mkdtemp(join(tmpdir(), "satellite-"));
  try {
    return await answer(call, scratch);
  } finally {
    await dropFolder(scratch);
  }
}

function baseFile(workspace: string): string {
  return join(kitHome, `pull-request-${workspace}.json`);
}

async function readBase(workspace: string) {
  return (await readJson(baseFile(workspace), baseShape)) ?? null;
}

async function keepBase(workspace: string, answer: PullRequestAnswer): Promise<void> {
  const before = await readBase(workspace);
  const base = knownBase(answer, before);
  if (JSON.stringify(base) !== JSON.stringify(before)) await writeJson(baseFile(workspace), base);
}

async function answer({ channel, request }: KitCall<"ask">, scratch: string): Promise<unknown> {
  const record = await readRecord();
  if (record?.step !== "ready") throw new Error("This copy isn't ready yet.");
  const project = await storedProject(record);
  const roots = channel.startsWith("processes.") ? await sessionRoots() : [];
  const place = { home: kitHome, store: kitStore(project) };
  const pullRequests = createPullRequests({ ...place, onNeeding: () => undefined }).handlers;
  const route = createRouter({
    ...createChanges({
      ...place,
      scratch,
      waitsForTrial: channel === "changes.list",
      pullRequestBase: async ({ workspace }, branch) => {
        const known = await readBase(workspace);
        return known?.branch === branch ? known.base : null;
      },
    }).handlers,
    ...createFiles(place).handlers,
    ...pullRequests,
    "pullRequest.read": async (asked, page) => {
      const answer = await pullRequests["pullRequest.read"](asked, page);
      await keepBase(asked.workspace.workspace, answer).catch(() => undefined);
      return answer;
    },
    ...createProcesses({
      roots: () =>
        roots.map(({ id, workspace, pid, createdAt, shell }) => ({
          owner,
          root: {
            session: id,
            workspace: { projectId: project.id, workspace },
            pid,
            spawnedAt: createdAt,
            shell,
          },
        })),
    }).handlers,
  });
  if (channel === "changes.file") {
    const file = bridgeRequests["changes.file"].request.safeParse(request);
    if (file.success) {
      const { workspace, view } = file.data;
      await route("changes.list", { workspace, view }, owner);
    }
  }
  if (channel === "pullRequest.log") {
    const log = bridgeRequests["pullRequest.log"].request.safeParse(request);
    if (log.success) {
      await route("pullRequest.read", { workspace: log.data.workspace, detail: true }, owner);
    }
  }
  return route(channel, request, owner);
}
