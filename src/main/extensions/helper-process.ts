import { mkdir } from "node:fs/promises";
import type { Readable } from "node:stream";
import type { ViewContext } from "../../shared/extensions/view-messages.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import { startProgram, type ProgramProcess } from "../platform/program-process.ts";
import { childEnvironment, claudeEnvironment } from "../platform/tools.ts";
import { applyOverlay, emptyOverlay, type Overlay } from "../profiles/profile-environment.ts";
import { resolveHelper } from "./helper-command.ts";

export interface HelperLaunch {
  folder: string;
  command: readonly string[];
  data: string;
}
export type HelperEvent =
  { id: string; kind: "message"; text: string } | { id: string; kind: "exit" };
export interface Helpers {
  run(wanted: ReadonlyMap<string, HelperLaunch>, context: ViewContext): Promise<void>;
  send(id: string, text: string): void;
  restart(id: string): Promise<void>;
  stopAll(): Promise<void>;
}
interface HelpersOptions {
  overlayOf: (projectId: string) => Promise<Overlay>;
  emit: (event: HelperEvent) => void;
  now?: () => number;
}
interface Running {
  child: ProgramProcess;
  key: string;
  context: string;
  stopping: boolean;
}

export const helperLimits = { lineBytes: 1_048_576, heldBytes: 8_388_608, crashesPerMinute: 3 };
const minuteMs = 60_000;
const notRunning = "This helper isn't running. Restart it from its view.";
const notReading = "This helper isn't reading its messages, so Satellite held this one back.";

function readLines(stream: Readable, onLine: (line: string) => void, onTooLong: () => void) {
  let held = "";
  let skipping = false;
  stream.setEncoding("utf8");
  stream.on("data", (chunk: string) => {
    const parts = chunk.split("\n");
    const last = parts.pop() ?? "";
    for (const part of parts) {
      const line = held + part;
      held = "";
      if (skipping) skipping = false;
      else if (Buffer.byteLength(line) > helperLimits.lineBytes) onTooLong();
      else onLine(line.replace(/\r$/, ""));
    }
    if (skipping) return;
    held += last;
    if (Buffer.byteLength(held) <= helperLimits.lineBytes) return;
    held = "";
    skipping = true;
    onTooLong();
  });
}

function contextLine(context: ViewContext): string {
  return `${JSON.stringify({ kind: "context", context })}\n`;
}

export function createHelpers({ overlayOf, emit, now = Date.now }: HelpersOptions): Helpers {
  const running = new Map<string, Running>();
  const crashes = new Map<string, number[]>();
  const down = new Map<string, string>();
  let wanted: ReadonlyMap<string, HelperLaunch> = new Map();
  let context: ViewContext = { project: null, workspace: null };
  let overlay: Overlay = emptyOverlay;
  let blocked: string | undefined;
  let closed = false;
  let queue = Promise.resolve();

  const inTurn = (work: () => Promise<void>) => {
    const run = queue.then(work);
    queue = run.catch((error: unknown) => {
      console.error("Satellite could not run an extension helper", error);
    });
    return run;
  };

  const keyOf = (launch: HelperLaunch) => JSON.stringify([launch, overlay]);

  const fail = (id: string, problem: string) => {
    down.set(id, problem);
    emit({ id, kind: "exit" });
  };

  const exitedOn = (id: string, entry: Running) => {
    if (running.get(id) === entry) running.delete(id);
    const cleanup = entry.child.end();
    if (entry.stopping || closed) return;
    const at = now();
    const recent = [...(crashes.get(id) ?? []).filter((time) => at - time < minuteMs), at];
    crashes.set(id, recent);
    console.error(`The helper of ${id} stopped by itself`);
    if (recent.length <= helperLimits.crashesPerMinute && wanted.has(id)) {
      void inTurn(async () => {
        await cleanup;
        await start(id);
      });
    } else fail(id, notRunning);
  };

  const start = async (id: string) => {
    const launch = wanted.get(id);
    if (launch === undefined || running.has(id) || blocked !== undefined || closed) return;
    const resolved = await resolveHelper(launch.folder, launch.command);
    if (!resolved.ok) {
      console.error(`Satellite could not start the helper of ${id}. ${resolved.problem}`);
      fail(id, resolved.problem);
      return;
    }
    await mkdir(launch.data, { recursive: true, mode: 0o700 });
    const env = {
      ...applyOverlay(claudeEnvironment(await childEnvironment()), overlay),
      SATELLITE_EXTENSION_DATA: launch.data,
    };
    const child = startProgram(resolved.file, resolved.args, { cwd: launch.folder, env });
    const entry: Running = {
      child,
      key: keyOf(launch),
      context: contextLine(context),
      stopping: false,
    };
    running.set(id, entry);
    child.onEnd((error) => {
      if (error !== undefined) console.error(`The helper of ${id} could not run`, error);
      exitedOn(id, entry);
    });
    readLines(
      child.stdout,
      (line) => {
        if (line.trim() !== "") emit({ id, kind: "message", text: line });
      },
      () => {
        console.error(`The helper of ${id} printed a line over 1 MiB, so Satellite stopped it`);
        void child.end();
      },
    );
    readLines(
      child.stderr,
      (line) => {
        console.error(`[${id}] ${line}`);
      },
      () => {
        console.error(`[${id}] printed a line over 1 MiB`);
      },
    );
    child.stdin.write(entry.context);
  };

  const stop = async (id: string) => {
    const entry = running.get(id);
    if (entry === undefined) return;
    entry.stopping = true;
    running.delete(id);
    await entry.child.end();
  };

  const settle = async () => {
    try {
      overlay = context.project === null ? emptyOverlay : await overlayOf(context.project.id);
      blocked = undefined;
    } catch (error) {
      blocked = error instanceof BridgeFailure ? error.message : notRunning;
      await Promise.all([...running.keys()].map(stop));
      throw error;
    }
    for (const [id, entry] of [...running]) {
      const launch = wanted.get(id);
      if (launch === undefined || entry.key !== keyOf(launch)) await stop(id);
    }
    for (const id of wanted.keys()) if (!down.has(id)) await start(id);
    const line = contextLine(context);
    for (const entry of running.values()) {
      if (entry.context === line) continue;
      entry.context = line;
      entry.child.stdin.write(line);
    }
  };

  return {
    run: (next, nextContext) =>
      inTurn(async () => {
        wanted = next;
        context = nextContext;
        for (const id of [...down.keys()]) if (!next.has(id)) down.delete(id);
        try {
          await settle();
        } catch (error) {
          for (const id of next.keys()) if (!down.has(id)) emit({ id, kind: "exit" });
          throw error;
        }
      }),
    send: (id, text) => {
      const entry = running.get(id);
      if (!entry?.child.stdin.writable) {
        throw new BridgeFailure("refused", blocked ?? down.get(id) ?? notRunning);
      }
      if (entry.child.stdin.writableLength > helperLimits.heldBytes) {
        throw new BridgeFailure("limit", notReading);
      }
      let message: unknown;
      try {
        message = JSON.parse(text);
      } catch {
        throw new BridgeFailure("invalid-request", "A helper message is JSON.");
      }
      entry.child.stdin.write(`${JSON.stringify({ kind: "message", message })}\n`);
    },
    restart: async (id) => {
      await queue;
      if (!wanted.has(id)) throw new BridgeFailure("refused", "Show a view of it first.");
      return inTurn(async () => {
        down.delete(id);
        if (blocked !== undefined) return settle();
        await stop(id);
        await start(id);
        const problem = down.get(id);
        if (problem !== undefined) throw new BridgeFailure("refused", problem);
      });
    },
    stopAll: () =>
      inTurn(async () => {
        closed = true;
        wanted = new Map();
        await Promise.all([...running.keys()].map(stop));
      }),
  };
}
