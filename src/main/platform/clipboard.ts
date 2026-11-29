import { appendFile } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { clipboard } from "electron";
import { underVerification } from "../window/verification.ts";

export async function copyText(text: string): Promise<void> {
  if (!underVerification()) {
    await clipboard.writeText(text);
    return;
  }
  const verifyFile = process.env["SATELLITE_VERIFY_COPIES"];
  if (verifyFile === undefined || !isAbsolute(verifyFile)) {
    throw new Error("a verified app never touches the clipboard");
  }
  await appendFile(verifyFile, `${JSON.stringify(text)}\n`);
}
