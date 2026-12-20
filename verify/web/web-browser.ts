import { app, BrowserWindow } from "electron";
import { prepareVerification, runsQuietly } from "../../src/main/window/verification.ts";

async function open(): Promise<void> {
  const window = new BrowserWindow({
    ...{ width: 1280, height: 800, show: false },
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  await window.loadURL("about:blank");
  if (!runsQuietly()) window.showInactive();
}

prepareVerification();
void app.whenReady().then(open);
