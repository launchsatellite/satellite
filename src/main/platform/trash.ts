import { appendFile } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { shell } from "electron";
import { drivenByVerify } from "../window/verification.ts";

export async function moveToTrash(path: string): Promise<void> {
  const verifyFile = process.env["SATELLITE_VERIFY_TRASH"];
  if (verifyFile !== undefined && isAbsolute(verifyFile) && drivenByVerify()) {
    await appendFile(verifyFile, `${path}\n`);
    return;
  }
  await shell.trashItem(path);
}
