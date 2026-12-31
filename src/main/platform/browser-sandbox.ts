import { app } from "electron";

export function startedWithoutSandbox(): boolean {
  return process.platform === "linux" && app.isPackaged && app.commandLine.hasSwitch("no-sandbox");
}
