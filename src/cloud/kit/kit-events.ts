import { appendFile, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import {
  allRested,
  placed,
  rested,
  workPlaces,
  workspaceAt,
  type AgentWork,
  type WorkPlace,
} from "../../main/sessions/agent-work.ts";
import {
  mainThread,
  nextState,
  type SessionEvent,
  type SessionState,
} from "../../main/sessions/session-status.ts";
import { hookEvents } from "../../main/sessions/claude-launch.ts";
import { turnFailure } from "../../shared/bridge-contract.ts";
import type { WorkspaceFolder } from "../../main/workspaces/worktree-nesting.ts";
import type { WorkspaceKey } from "../../shared/bridge-contract.ts";
import { sessionsFolder } from "./kit-folders.ts";

export interface SessionStory {
  readonly state: SessionState;
  readonly places: readonly WorkPlace[];
  readonly reported: boolean;
  readonly conversation: string | null;
  readonly at: number;
}

const logLimit = 512 * 1024;
const keptLines = 500;
const agent = z.string().max(128).nullable();
const place = z.object({ path: z.string().max(4096), named: z.boolean() });
const eventLine = z.object({
  at: z.int().nonnegative(),
  conversation: z.uuid().nullable(),
  event: z.discriminatedUnion("name", [
    z.object({ name: z.literal("Notification"), type: z.string().nullable(), agent }),
    z.object({ name: z.enum(["PermissionRequest", "SubagentStart", "SubagentStop"]), agent }),
    z.object({
      name: z.enum(["PostToolUse", "PostToolUseFailure"]),
      agent,
      place: place.optional(),
    }),
    z.object({ name: z.literal("StopFailure"), failure: turnFailure }),
    z.object({
      name: z.enum(["UserPromptSubmit", "Stop", "AnswerKey", "DeclineKey", "Interrupted"]),
    }),
    z.object({
      name: z.literal("Reported"),
      status: z.enum(["idle", "working", "needs-you", "done"]),
    }),
    z.object({ name: z.literal("Unreported") }),
  ]),
});
export type LoggedEvent = z.output<typeof eventLine>["event"];

function logOf(id: string): string {
  return join(sessionsFolder, id, "events");
}

function parsedLine(line: string) {
  try {
    const parsed = eventLine.safeParse(JSON.parse(line));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

export function hookName(name: string) {
  return hookEvents.find((known) => known === name);
}

export async function logEvent(
  id: string,
  event: SessionEvent | { name: "Unreported" },
  conversation: string | null,
): Promise<void> {
  const line = `${JSON.stringify({ at: Date.now(), conversation, event })}\n`;
  const file = logOf(id);
  const size = await stat(file).then(
    (entry) => entry.size,
    () => 0,
  );
  if (size <= logLimit) {
    await appendFile(file, line, { mode: 0o600 });
    return;
  }
  const text = await readFile(file, "utf8");
  const kept = text.split("\n").slice(-keptLines).join("\n");
  const known = conversation ?? storyOf(text, "main", []).conversation;
  const begun = { at: Date.now(), conversation: known, event: { name: "UserPromptSubmit" } };
  const next = `${file}.${String(process.pid)}`;
  await writeFile(next, `${JSON.stringify(begun)}\n${kept}${line}`, { mode: 0o600 });
  await rename(next, file);
}

export function storyOf(
  text: string,
  own: WorkspaceKey,
  folders: readonly WorkspaceFolder[],
): SessionStory {
  let state: SessionState = { status: "idle", askers: [] };
  let work: AgentWork = new Map();
  let reported = false;
  let conversation: string | null = null;
  let at = 0;
  for (const line of text.split("\n")) {
    const entry = line === "" ? undefined : parsedLine(line);
    if (entry === undefined) continue;
    const { event } = entry;
    at = Math.max(at, entry.at);
    if (event.name === "UserPromptSubmit") conversation = entry.conversation ?? conversation;
    if (event.name === "Unreported") {
      reported = false;
      work = allRested(work, entry.at);
      state = { status: "idle", askers: [] };
      continue;
    }
    if (event.name === "Reported") reported = true;
    if (event.name === "PostToolUse" || event.name === "PostToolUseFailure") {
      const known = { name: event.name, agent: event.agent };
      state = nextState(
        state,
        event.place === undefined ? known : { ...known, place: event.place },
      );
      if (event.place === undefined || event.agent === null) continue;
      const found = workspaceAt(folders, own, event.place.path);
      work =
        found === undefined
          ? rested(work, event.agent, entry.at)
          : placed(
              work,
              event.agent,
              found.workspace,
              event.place.named ? found.file : null,
              entry.at,
            );
      continue;
    }
    state = nextState(state, event);
    if (event.name === "SubagentStop" && event.agent !== null) {
      work = rested(work, event.agent, entry.at);
    }
    if (event.name === "Stop") work = rested(work, mainThread, entry.at);
    if (event.name === "StopFailure" || event.name === "Interrupted")
      work = allRested(work, entry.at);
  }
  return { state, places: workPlaces(work), reported, conversation, at };
}

export async function readStory(
  id: string,
  own: WorkspaceKey,
  folders: readonly WorkspaceFolder[],
): Promise<SessionStory> {
  const text = await readFile(logOf(id), "utf8").catch(() => "");
  return storyOf(text, own, folders);
}
