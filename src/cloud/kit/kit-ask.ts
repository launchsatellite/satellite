import { createChanges } from "../../main/changes/changes-handlers.ts";
import { createRouter, type BridgeOwner } from "../../main/bridge/registry.ts";
import { createFiles } from "../../main/files/files-handlers.ts";
import { createProcesses } from "../../main/processes/processes-handlers.ts";
import { createPullRequests } from "../../main/pull-request/pull-request-reads.ts";
import { bridgeRequests } from "../../shared/bridge-contract.ts";
import type { KitCall } from "../kit-calls.ts";
import { kitHome } from "./kit-folders.ts";
import { kitStore, readRecord, storedProject } from "./kit-project.ts";
import { sessionRoots } from "./kit-sessions.ts";

const owner: BridgeOwner = { id: 1, emit: () => undefined, onGone: () => undefined };

export async function ask({ channel, request }: KitCall<"ask">): Promise<unknown> {
  const record = await readRecord();
  if (record?.step !== "ready") throw new Error("This copy isn't ready yet.");
  const project = await storedProject(record);
  const roots = channel.startsWith("processes.") ? await sessionRoots() : [];
  const place = { home: kitHome, store: kitStore(project) };
  const route = createRouter({
    ...createChanges({ ...place, waitsForTrial: true }).handlers,
    ...createFiles(place).handlers,
    ...createPullRequests({ ...place, onNeeding: () => undefined }).handlers,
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
