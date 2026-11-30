import { z } from "zod";
import { bridgeLimits } from "../../shared/bridge-contract.ts";

export const maxArguments = 100;

const environmentChars = 64 * 1024 * 1024;
const text = z.string().max(1024 * 1024);
const launch = z.uuid();
const cols = z.int().min(bridgeLimits.cols.min).max(bridgeLimits.cols.max);
const rows = z.int().min(bridgeLimits.rows.min).max(bridgeLimits.rows.max);
export const time = z.int().min(0);
export const processId = z
  .int()
  .min(0)
  .max(2 ** 32 - 1);

const environment = z
  .record(z.string(), z.string())
  .refine(
    (env) =>
      Object.entries(env).reduce((sum, [name, value]) => sum + name.length + value.length, 0) <=
      environmentChars,
  );

export const terminalRequest = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("start"),
    launch,
    command: z.strictObject({ file: text.min(1), args: z.array(text).max(1000) }),
    args: z.array(text).max(maxArguments),
    cwd: text.min(1),
    cols,
    rows,
    env: environment,
  }),
  z.strictObject({
    kind: z.literal("write"),
    launch,
    data: z.string().max(bridgeLimits.terminalWriteChars),
  }),
  z.strictObject({ kind: z.literal("resize"), launch, cols, rows }),
  z.strictObject({
    kind: z.literal("ack"),
    launch,
    chars: z.int().min(0).max(bridgeLimits.terminalOutputChars),
  }),
  z.strictObject({ kind: z.literal("kill"), launch }),
]);

export const terminalNews = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("ready") }),
  z.strictObject({ kind: z.literal("started"), launch, pid: processId, before: time, after: time }),
  z.strictObject({ kind: z.literal("pid"), launch, pid: processId.min(1), after: time }),
  z.strictObject({
    kind: z.literal("data"),
    launch,
    data: z.string().max(bridgeLimits.terminalOutputChars),
  }),
  z.strictObject({
    kind: z.literal("exit"),
    launch,
    exitCode: z.int(),
    signal: z.int().nullable(),
  }),
  z.strictObject({ kind: z.literal("failed"), launch }),
  z.strictObject({ kind: z.literal("unconfirmed"), launch }),
  z.strictObject({ kind: z.literal("killed"), launch }),
]);

export type TerminalRequest = z.output<typeof terminalRequest>;
export type TerminalStart = Extract<TerminalRequest, { kind: "start" }>;
export type TerminalNews = z.output<typeof terminalNews>;
