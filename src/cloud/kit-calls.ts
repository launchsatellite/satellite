import { z } from "zod";
import {
  agentId,
  agentKey,
  firstMessage,
  ghLogin,
  copySession,
  copySessionsLimit,
  copyWorkspaces,
  sessionProgram,
  workspaceKey,
} from "../shared/bridge-contract.ts";
import { copyVariables, setupChars, setupCommand } from "../shared/cloud-choices.ts";
import { githubRepository } from "../shared/extensions/official.ts";

export type KitVerb = keyof typeof kitCalls;
export type KitCall<V extends KitVerb> = z.output<(typeof kitCalls)[V]>;
export type CopyReport = z.output<typeof copyReport>;
export type CopyStep = z.output<typeof copyStep>;
export type SessionOpen = z.input<typeof kitCalls.open>;
export type HeardKey = z.output<typeof kitCalls.key>["name"];
export type CopySession = CopyReport["sessions"][number];
export type AskedChannel = z.output<typeof askedChannel>;

export const copyHome = "/vercel";
export const kitFile = ".satellite/kit.mjs";
export const kitPath = `${copyHome}/${kitFile}`;
export const unprepared = "This copy isn't prepared yet.";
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
const time = z.int().nonnegative();
const stamp = z.string().regex(/^[0-9a-f]{64}$/);
const commandWords = z
  .array(
    z
      .string()
      .max(4096)
      .regex(/^[^\0]*$/),
  )
  .min(1)
  .max(101);
export const copyId = z.union([z.uuid(), z.literal("deck"), z.literal("base")]);
const copyStep = z.enum(["github", "clone", "setup", "ready", "failed"]);

export const kitCalls = {
  prepare: z.strictObject({
    copy: copyId,
    repository: githubRepository.nullable(),
    setup: setupCommand.nullable(),
  }),
  setup: z.strictObject({ setup: setupCommand }),
  variables: z.strictObject({ variables: copyVariables }),
  account: z.strictObject({}),
  report: z.strictObject({ since: stamp.nullable(), waitMs: z.int().min(0).max(reportWaitMs) }),
  open: z
    .strictObject({
      id: z.uuid(),
      program: sessionProgram,
      agent: agentKey.nullable(),
      workspace: workspaceKey,
      command: commandWords.nullable(),
      firstMessage: firstMessage.nullable(),
      attach: z.literal(true).optional(),
    })
    .refine(({ program, command }) => program === "custom" || command === null),
  close: z.strictObject({ id: z.uuid() }),
  ask: z.strictObject({ channel: askedChannel, request: z.unknown() }),
  key: z.strictObject({
    id: z.uuid(),
    name: z.enum(["AnswerKey", "DeclineKey", "Interrupted"]),
    since: time,
  }),
  hook: z.strictObject({ id: z.uuid(), name: z.string().max(40) }),
  listen: z.strictObject({ id: z.uuid() }),
  make: z.strictObject({}),
};

export const copyReport = z.object({
  version: z.string().max(64),
  stamp,
  at: time,
  activeAt: time,
  step: copyStep,
  setup: z.enum(["none", "running", "done", "failed"]),
  setupCommand: z.string().max(setupChars).nullable().default(null),
  variables: copyVariables.nullable().default(null),
  github: z.strictObject({ account: z.string().regex(ghLogin).nullable() }).nullable(),
  problem: z.string().max(problemChars).nullable(),
  unpushed: z
    .strictObject({
      names: z.array(z.string().min(1).max(255)).max(unpushedNames),
      more: z.int().nonnegative(),
    })
    .nullable(),
  workspaces: copyWorkspaces,
  agents: z.array(agentId).max(agentId.options.length),
  sessions: z.array(copySession).max(copySessionsLimit),
});

export function kitArguments<V extends KitVerb>(
  verb: V,
  call: z.input<(typeof kitCalls)[V]>,
): string[] {
  return [verb, JSON.stringify(kitCalls[verb].parse(call))];
}
