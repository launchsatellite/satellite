import { win32 } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createOutputFlow, type OutputFlow } from "../terminal/output-flow.ts";
import { type ProcessEntry, windowsProgram } from "./process-table.ts";
import { ptyConnectBoundMs } from "./process-tree.ts";
import type { PtyProcess, spawnPty } from "./pty.ts";
import { isGone } from "./session-process.ts";
import { terminalRequest, type TerminalNews, type TerminalStart } from "./terminal-messages.ts";

interface Hosted {
  readonly launch: string;
  readonly program: string;
  readonly pty: PtyProcess;
  readonly output: OutputFlow;
  toldPid: boolean;
  exited: boolean;
}

interface HostOptions {
  post: (news: TerminalNews) => void;
  spawn: typeof spawnPty;
  readTable: () => Promise<ProcessEntry[]>;
  gone?: (pid: number) => boolean;
  platform?: NodeJS.Platform;
  connectBoundMs?: number;
}

const pidCheckMs = 50;
const startedNothing = [
  /^Failed to load native module: conpty\.node, /,
  /^File not found: /,
  /^Cannot launch conpty$/,
  /^forkpty\(3\) failed\.$/,
  /^(?:posix_openpt|grantpt|unlockpt|open slave pty|tcsetattr|posix_spawn) failed: /,
  /^ioctl\((?:TIOCPTYGNAME|TIOCSWINSZ)\) failed: /,
  /^posix_spawnattr_(?:setflags|setsigdefault|setsigmask) failed: /,
];

function attempt(act: () => void): void {
  try {
    act();
  } catch {
    return;
  }
}

export function createTerminalHost({
  post,
  spawn,
  readTable,
  gone = isGone,
  platform = process.platform,
  connectBoundMs = ptyConnectBoundMs,
}: HostOptions): (message: unknown) => void {
  const terminals = new Map<string, Hosted>();

  const tellPid = (hosted: Hosted) => {
    if (hosted.toldPid || hosted.pty.pid === 0) return;
    hosted.toldPid = true;
    post({ kind: "pid", launch: hosted.launch, pid: hosted.pty.pid, after: Date.now() });
  };

  const awaitPid = async (hosted: Hosted) => {
    while (!hosted.toldPid && !hosted.exited) {
      await delay(pidCheckMs);
      tellPid(hosted);
    }
  };

  const leftNothing = async (hosted: Hosted) => {
    const table = await readTable();
    const others = [...terminals.values()];
    const deadline = performance.now() + connectBoundMs;
    const connecting = () => others.some(({ exited, pty }) => !exited && pty.pid === 0);
    while (connecting() && performance.now() < deadline) await delay(pidCheckMs);
    const known = new Set(others.map(({ pty }) => pty.pid));
    return (
      table.length > 0 &&
      !table.some(
        ({ pid, parent, name }) =>
          parent === process.pid && name === hosted.program && !known.has(pid),
      )
    );
  };

  const exit = async (hosted: Hosted, exitCode: number | undefined, signal: number | undefined) => {
    const { launch, output, pty } = hosted;
    hosted.exited = true;
    terminals.delete(launch);
    output.finish();
    tellPid(hosted);
    const reported = exitCode !== undefined && Number.isInteger(exitCode);
    if (!reported || (platform !== "win32" && !gone(pty.pid))) {
      post({ kind: "unconfirmed", launch });
    } else if (platform !== "win32" || pty.pid !== 0) {
      post({ kind: "exit", launch, exitCode, signal: signal ?? null });
    } else {
      const failed = exitCode !== -1 || (await leftNothing(hosted));
      post({ kind: failed ? "failed" : "unconfirmed", launch });
    }
  };

  const start = ({ launch, command, args, cwd, cols, rows, env }: TerminalStart) => {
    if (terminals.has(launch)) return;
    const before = Date.now();
    let pty: PtyProcess;
    try {
      pty = spawn(command, args, { cwd, cols, rows, env });
    } catch (error) {
      const failed =
        error instanceof Error && startedNothing.some((message) => message.test(error.message));
      post({ kind: failed ? "failed" : "unconfirmed", launch });
      return;
    }
    const after = Date.now();
    const output = createOutputFlow({
      emit: (data) => {
        post({ kind: "data", launch, data });
      },
      pause: () => {
        pty.pause();
      },
      resume: () => {
        pty.resume();
      },
    });
    const program = windowsProgram(win32.basename(command.file));
    const hosted = { launch, program, pty, output, toldPid: pty.pid !== 0, exited: false };
    terminals.set(launch, hosted);
    post({ kind: "started", launch, pid: pty.pid, before, after });
    pty.onData((data) => {
      output.push(data);
    });
    pty.onExit((exitCode, signal) => {
      void exit(hosted, exitCode, signal);
    });
    void awaitPid(hosted);
  };

  const kill = async (launch: string) => {
    const hosted = terminals.get(launch);
    attempt(() => hosted?.output.stop());
    await hosted?.pty.kill().catch(() => undefined);
    post({ kind: "killed", launch });
  };

  return (message) => {
    const parsed = terminalRequest.safeParse(message);
    if (!parsed.success) return;
    const request = parsed.data;
    const hosted = terminals.get(request.launch);
    if (request.kind === "start") start(request);
    else if (request.kind === "kill") void kill(request.launch);
    else if (request.kind === "write") attempt(() => hosted?.pty.write(request.data));
    else if (request.kind === "ack") attempt(() => hosted?.output.ack(request.chars));
    else attempt(() => hosted?.pty.resize(request.cols, request.rows));
  };
}
