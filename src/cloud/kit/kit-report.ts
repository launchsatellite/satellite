import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import type { WorkspaceView } from "../../shared/bridge-contract.ts";
import { copyReport, type CopyReport, type KitCall } from "../kit-calls.ts";
import { githubAccount, startMaker } from "./kit-make.ts";
import {
  foldersOf,
  readRecord,
  readVariables,
  recordFile,
  storedProject,
  unpushedWork,
  workspaceViews,
} from "./kit-project.ts";
import { installedAgents, readSessions } from "./kit-sessions.ts";

const lookEveryMs = 1500;
const gitEveryMs = 10_000;

function hashOf(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export async function report({ since, waitMs }: KitCall<"report">): Promise<CopyReport> {
  const until = Date.now() + waitMs;
  const version = createHash("sha256")
    .update(await readFile(process.argv[1] ?? ""))
    .digest("hex");
  let readAt = 0;
  let project: Awaited<ReturnType<typeof storedProject>> | undefined;
  let workspaces: WorkspaceView[] = [];
  let unpushed: CopyReport["unpushed"] = null;
  let github: CopyReport["github"] = null;
  let agents: CopyReport["agents"] = [];
  for (;;) {
    const record = await readRecord();
    const { mtimeMs: movedAt } = await stat(recordFile).catch(() => ({ mtimeMs: 0 }));
    if (record === undefined) throw new Error("This copy isn't prepared yet.");
    if (readAt === 0) startMaker(record);
    if (
      Date.now() - readAt >= gitEveryMs ||
      (record.step === "ready") !== (project !== undefined)
    ) {
      readAt = Date.now();
      github = record.repository === null ? null : await githubAccount();
      agents = await installedAgents();
      if (record.step === "ready") {
        project = await storedProject(record);
        workspaces = await workspaceViews(project);
        unpushed = await unpushedWork(project, workspaces);
      }
    }
    const sessions = await readSessions(project === undefined ? [] : foldersOf(project));
    const steady = {
      version,
      step: record.step,
      setup: record.setupState,
      setupCommand: record.setup,
      variables: await readVariables(),
      problem: record.problem,
      github,
      unpushed,
      workspaces,
      agents,
      sessions,
    };
    const stamp = hashOf({
      ...steady,
      sessions: sessions.map((session) => ({ ...session, title: "", activeAt: 0 })),
    });
    if (stamp !== since || Date.now() + lookEveryMs >= until) {
      return copyReport.parse({
        ...steady,
        stamp,
        at: Date.now(),
        activeAt: Math.max(
          Math.floor(movedAt),
          ...sessions.filter((s) => s.state === "running").map((s) => s.activeAt),
        ),
      });
    }
    await delay(lookEveryMs);
  }
}
