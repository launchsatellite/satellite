import { tmpdir } from "node:os";
import { z } from "zod";
import type { ProfileTool } from "../../shared/profiles.ts";
import { askTool } from "../platform/tools.ts";
import type { Overlay } from "./profile-environment.ts";

export type AskInTurn = <T>(tool: ProfileTool, folder: string, ask: () => Promise<T>) => Promise<T>;

const outputLimit = 64 * 1024;
const appServerAnswer = z.looseObject({ id: z.literal(2), result: z.unknown() });

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function createTurns(): AskInTurn {
  const last = new Map<string, Promise<unknown>>();
  return (tool, folder, ask) => {
    const key = JSON.stringify([tool, folder]);
    const before = last.get(key);
    const mine = before === undefined ? ask() : before.then(ask, ask);
    last.set(key, mine);
    const leave = () => {
      if (last.get(key) === mine) last.delete(key);
    };
    void mine.then(leave, leave);
    return mine;
  };
}

export async function askAppServer(
  overlay: Overlay,
  method: string,
  params: unknown,
  { version, timeoutMs }: { version: string; timeoutMs: number },
): Promise<unknown> {
  const messages = [
    { id: 1, method: "initialize", params: { clientInfo: { name: "satellite", version } } },
    { method: "initialized" },
    { id: 2, method, params },
  ];
  try {
    const line = await askTool("codex", ["app-server"], {
      overlay,
      asSession: true,
      cwd: tmpdir(),
      lines: messages.map((message) => JSON.stringify(message)),
      answers: (text) => z.looseObject({ id: z.literal(2) }).safeParse(parsedJson(text)).success,
      timeoutMs,
      outputLimit,
    });
    const parsed = appServerAnswer.safeParse(line === undefined ? undefined : parsedJson(line));
    return parsed.success ? parsed.data.result : undefined;
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Codex's app server failed");
    return undefined;
  }
}
