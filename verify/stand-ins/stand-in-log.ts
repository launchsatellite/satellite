import { appendFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { z } from "zod";

const standInEventSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("start"),
    tool: z.enum(["agent", "claude", "codex", "grok", "gh", "vercel"]),
    pid: z.int(),
    parent: z.int().optional(),
    args: z.array(z.string()),
    cwd: z.string().optional(),
    call: z.enum(["pull-request", "threads", "run-events", "failed-log"]).nullable().optional(),
    env: z
      .strictObject({
        folders: z.record(z.string(), z.string()),
        signIn: z.array(z.string()),
        place: z.record(z.string(), z.string()),
      })
      .optional(),
  }),
  z.strictObject({ type: z.literal("input"), data: z.string() }),
  z.strictObject({ type: z.literal("resize"), pid: z.int(), cols: z.int(), rows: z.int() }),
  z.strictObject({ type: z.literal("child"), pid: z.int() }),
  z.strictObject({ type: z.literal("server"), pid: z.int(), port: z.int(), child: z.int() }),
  z.strictObject({ type: z.literal("hook"), event: z.string(), status: z.int() }),
]);

export type StandInEvent = z.infer<typeof standInEventSchema>;

export function appendStandInEvent(
  event: StandInEvent,
  log = process.env["SATELLITE_VERIFY_LOG"],
): void {
  if (log === undefined || log === "") throw new Error("SATELLITE_VERIFY_LOG is not set");
  appendFileSync(log, `${JSON.stringify(event)}\n`);
}

export async function readStandInEvents(file: string): Promise<StandInEvent[]> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return [];
    throw error;
  }
  return writtenLines(text).map((line) => standInEventSchema.parse(JSON.parse(line)));
}

export function writtenLines(text: string): string[] {
  return text
    .split("\n")
    .slice(0, -1)
    .filter((line) => line !== "");
}
