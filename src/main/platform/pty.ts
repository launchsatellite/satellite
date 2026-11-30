import { setTimeout as delay } from "node:timers/promises";
import { spawn } from "node-pty";
import {
  endUnixTree,
  endWindowsTree,
  forceKillGraceMs,
  ptyConnectBoundMs,
} from "./process-tree.ts";
import type { ResolvedCommand } from "./tools.ts";

export interface PtyProcess {
  readonly pid: number;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  pause(): void;
  resume(): void;
  kill(): Promise<void>;
  onData(listener: (data: string) => void): void;
  onExit(listener: (exitCode: number | undefined, signal: number | undefined) => void): void;
}

const connectCheckMs = 50;

export function windowsCommandLine(args: readonly string[]): string {
  return args
    .map(
      (arg) =>
        `"${arg.replace(/(\\*)("|$)/g, (_, slashes: string, end: string) => `${slashes}${slashes}${end === '"' ? '\\"' : ""}`)}"`,
    )
    .join(" ");
}

export function ptyArguments(
  argv: string[],
  platform: NodeJS.Platform = process.platform,
): string[] | string {
  return platform === "win32" && argv.length > 0 ? windowsCommandLine(argv) : argv;
}

export function spawnPty(
  command: ResolvedCommand,
  args: readonly string[],
  options: { cwd: string; cols: number; rows: number; env: Record<string, string> },
): PtyProcess {
  const argv = [...command.args, ...args];
  const pty = spawn(command.file, ptyArguments(argv), {
    name: "xterm-256color",
    cwd: options.cwd,
    cols: options.cols,
    rows: options.rows,
    env: { ...options.env, TERM: "xterm-256color", COLORTERM: "truecolor" },
  });
  let ended = false;
  const exited = new Promise<void>((resolve) => {
    pty.onExit(() => {
      ended = true;
      resolve();
    });
  });
  let killing: Promise<void> | undefined;
  const endWindows = async () => {
    const deadline = Date.now() + ptyConnectBoundMs;
    while (!ended && pty.pid === 0 && Date.now() < deadline) await delay(connectCheckMs);
    if (!ended && pty.pid !== 0) await endWindowsTree(pty.pid);
    await Promise.race([exited, delay(forceKillGraceMs)]);
    if (!ended) pty.kill();
  };
  return {
    get pid() {
      return pty.pid;
    },
    write(data) {
      if (!ended) pty.write(data);
    },
    resize(cols, rows) {
      if (!ended) pty.resize(cols, rows);
    },
    pause() {
      pty.pause();
    },
    resume() {
      pty.resume();
    },
    kill() {
      killing ??=
        process.platform === "win32"
          ? endWindows()
          : endUnixTree(pty.pid, exited, forceKillGraceMs, ended);
      return killing;
    },
    onData(listener) {
      pty.onData(listener);
    },
    onExit(listener) {
      pty.onExit(({ exitCode, signal }) => {
        listener(exitCode, signal === 0 ? undefined : signal);
      });
    },
  };
}
