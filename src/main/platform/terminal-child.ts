import { join } from "node:path";
import { app, utilityProcess } from "electron";
import type { TerminalChild } from "./terminal-client.ts";

export function forkTerminals(): TerminalChild {
  if (!app.isReady()) throw new Error("Satellite isn't ready to run terminals yet.");
  const child = utilityProcess.fork(join(import.meta.dirname, "terminal-process.js"), [], {
    serviceName: "Satellite terminals",
    stdio: "ignore",
  });
  child.on("error", () => undefined);
  return {
    get pid() {
      return child.pid ?? 0;
    },
    post: (request) => {
      child.postMessage(request);
    },
    onMessage: (listener) => {
      child.on("message", listener);
    },
    onExit: (listener) => {
      child.on("exit", listener);
    },
    kill: () => {
      child.kill();
    },
  };
}
