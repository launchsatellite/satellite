import { appendFile } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { clipboard } from "electron";
import { startedByDriver } from "../window/verification.ts";

export async function viewClipboardAllowed(page: string): Promise<boolean> {
  if (!startedByDriver()) return true;
  const verifyFile = process.env["SATELLITE_VERIFY_COPIES"];
  if (verifyFile === undefined || !isAbsolute(verifyFile)) return false;
  await appendFile(verifyFile, `${JSON.stringify(`view ${page}`)}\n`);
  return false;
}

export async function copyText(text: string): Promise<void> {
  if (!startedByDriver()) {
    await clipboard.writeText(text);
    return;
  }
  const verifyFile = process.env["SATELLITE_VERIFY_COPIES"];
  if (verifyFile === undefined || !isAbsolute(verifyFile)) {
    throw new Error("a verified app never touches the clipboard");
  }
  await appendFile(verifyFile, `${JSON.stringify(text)}\n`);
}
