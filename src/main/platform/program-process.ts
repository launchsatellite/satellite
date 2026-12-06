import { spawn } from "node:child_process";
import type { Readable, Writable } from "node:stream";
import { endUnixTree, endWindowsChild, forceKillGraceMs } from "./process-tree.ts";

export interface ProgramProcess {
  stdin: Writable;
  stdout: Readable;
  stderr: Readable;
  onEnd(listener: (error?: Error) => void): void;
  end(): Promise<void>;
}

export function startProgram(
  file: string,
  args: readonly string[],
  options: { cwd: string; env: Record<string, string> },
): ProgramProcess {
  const child = spawn(file, args, {
    ...options,
    shell: false,
    windowsHide: true,
    detached: process.platform !== "win32",
    stdio: ["pipe", "pipe", "pipe"],
  });
  const exited = new Promise<void>((settle) => {
    child.once("exit", () => {
      settle();
    });
  });
  child.stdin.on("error", () => undefined);
  return {
    stdin: child.stdin,
    stdout: child.stdout,
    stderr: child.stderr,
    onEnd: (listener) => {
      let ended = false;
      const once = (error?: Error) => {
        if (ended) return;
        ended = true;
        listener(error);
      };
      child.once("exit", () => {
        once();
      });
      child.once("error", once);
    },
    end: async () => {
      if (child.pid === undefined) return;
      if (process.platform === "win32") {
        await endWindowsChild(child);
        return;
      }
      const gone = child.exitCode !== null || child.signalCode !== null;
      await endUnixTree(child.pid, exited, forceKillGraceMs, gone);
    },
  };
}
