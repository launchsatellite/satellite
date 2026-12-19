import { z } from "zod";
import {
  agentKey,
  firstMessage,
  sessionStatus,
  turnFailure,
  workspaceKey,
  workspaceView,
  bridgeLimits,
} from "../shared/bridge-contract.ts";
import { githubRepository } from "../shared/extensions/official.ts";

export type KitVerb = keyof typeof kitCalls;
export type KitCall<V extends KitVerb> = z.output<(typeof kitCalls)[V]>;
export type CopyReport = z.output<typeof copyReport>;
export type CopyStep = z.output<typeof copyStep>;
export type SessionOpen = z.input<typeof kitCalls.open>;
export type HeardKey = z.output<typeof kitCalls.key>["name"];
export type CopySession = CopyReport["sessions"][number];
export type AskedChannel = z.output<typeof askedChannel>;

export const kitFile = ".satellite/kit.mjs";
export const reportWaitMs = 25_000;
export const askedChannel = z.enum([
  "changes.list",
  "changes.file",
  "files.list",
  "files.read",
  "files.find",
  "pullRequest.read",
  "pullRequest.log",
  "processes.list",
  "processes.stop",
]);

export const problemChars = 300;
export const unpushedNames = 50;
const sessionsLimit = 40;
const placesLimit = 64;
const setupChars = 2000;
const time = z.int().nonnegative();
const stamp = z.string().regex(/^[0-9a-f]{64}$/);
const commandWords = z.array(z.string().max(4096)).min(1).max(101);
export const sessionProgram = z.enum(["claude", "codex", "grok", "custom", "shell", "github"]);
export const copyId = z.union([z.uuid(), z.literal("deck"), z.literal("base")]);
const copyStep = z.enum(["github", "clone", "setup", "ready", "failed"]);

export const kitCalls = {
  prepare: z.strictObject({
    copy: copyId,
    repository: githubRepository.nullable(),
    setup: z.string().max(setupChars).nullable(),
  }),
  setup: z.strictObject({ setup: z.string().max(setupChars) }),
  report: z.strictObject({ since: stamp.nullable(), waitMs: z.int().min(0).max(reportWaitMs) }),
  open: z
    .strictObject({
      id: z.uuid(),
      program: sessionProgram,
      agent: agentKey.nullable(),
      workspace: workspaceKey,
      command: commandWords.nullable(),
      firstMessage: firstMessage.nullable(),
    })
    .refine(({ program, command }) => (program === "custom") === (command !== null)),
  close: z.strictObject({ id: z.uuid() }),
  ask: z.strictObject({ channel: askedChannel, request: z.unknown() }),
  key: z.strictObject({ id: z.uuid(), name: z.enum(["AnswerKey", "DeclineKey", "Interrupted"]) }),
  hook: z.strictObject({ id: z.uuid(), name: z.string().max(40) }),
  listen: z.strictObject({ id: z.uuid() }),
  make: z.strictObject({}),
};

export const copyReport = z.strictObject({
  version: z.string().max(64),
  stamp,
  at: time,
  activeAt: time,
  step: copyStep,
  setup: z.enum(["none", "running", "done", "failed"]),
  github: z.strictObject({ account: z.string().max(39).nullable() }).nullable(),
  problem: z.string().max(problemChars).nullable(),
  unpushed: z
    .strictObject({
      names: z.array(z.string().min(1).max(255)).max(unpushedNames),
      more: z.int().nonnegative(),
    })
    .nullable(),
  workspaces: z
    .array(workspaceView)
    .max(bridgeLimits.workspacesPerProject + bridgeLimits.outsideWorktreesPerProject + 1),
  sessions: z
    .array(
      z.strictObject({
        id: z.uuid(),
        program: sessionProgram,
        agent: agentKey.nullable(),
        workspace: workspaceKey,
        title: z.string().max(200),
        state: z.enum(["running", "asleep", "ended"]),
        status: sessionStatus,
        failure: turnFailure.nullable(),
        reported: z.boolean(),
        activeAt: time,
        createdAt: time,
        places: z
          .array(
            z.strictObject({
              workspace: workspaceKey,
              active: z.boolean(),
              at: time,
              file: z.string().max(4096).nullable(),
            }),
          )
          .max(placesLimit),
      }),
    )
    .max(sessionsLimit),
});

export function kitArguments<V extends KitVerb>(
  verb: V,
  call: z.input<(typeof kitCalls)[V]>,
): string[] {
  return [verb, JSON.stringify(kitCalls[verb].parse(call))];
}
