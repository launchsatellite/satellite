import { constants } from "node:fs";
import { mkdir, open, opendir, unlink, type FileHandle } from "node:fs/promises";
import { join } from "node:path";
import { filesLimits, looksLimits } from "../../shared/bridge-contract.ts";
import { readImageHeader } from "../files/image-size.ts";
import { isMissing, noFollow, nonBlocking, noTerminal } from "../platform/file-system.ts";
import { writeFileAtomically } from "../state/json-file.ts";

export interface Square {
  x: number;
  y: number;
  width: number;
  height: number;
}
export type IconCut = (bytes: Buffer) => Buffer | undefined;
export type CutIcon = { kind: "icon"; png: Buffer } | { kind: "refused"; sentence: string };

export const iconRefusals = {
  unreadable: "Satellite couldn't read that file. Choose another image.",
  notImage: "That file isn't a PNG or JPEG Satellite can read. Choose another image.",
  tooLarge: "That image is over 20 MB. Choose a smaller one.",
  tooManyPixels: "That image is over 50 megapixels. Choose a smaller one.",
};

const readFlags = constants.O_RDONLY | nonBlocking | noTerminal;
const iconsFolder = "project-icons";
const sweptEntries = 1000;
const iconName = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.png$/;

async function readBounded(
  handle: FileHandle,
  expected: number,
  limit: number,
): Promise<Buffer | "too-large" | undefined> {
  const buffer = Buffer.alloc(expected + 1);
  let filled = 0;
  for (;;) {
    const { bytesRead } = await handle.read(buffer, filled, buffer.length - filled, filled);
    if (bytesRead === 0) return buffer.subarray(0, filled);
    filled += bytesRead;
    if (filled === buffer.length) return expected >= limit ? "too-large" : undefined;
  }
}

async function readRegularFile(
  path: string,
  flags: number,
  limit: number,
): Promise<Buffer | "too-large" | undefined> {
  let handle: FileHandle;
  try {
    handle = await open(path, flags);
  } catch {
    return undefined;
  }
  try {
    const info = await handle.stat();
    if (!info.isFile()) return undefined;
    if (info.size > limit) return "too-large";
    return await readBounded(handle, Math.min(info.size, limit), limit);
  } catch {
    return undefined;
  } finally {
    await handle.close();
  }
}

function iconFile(home: string, projectId: string): string {
  return join(home, iconsFolder, `${projectId}.png`);
}

export function middleSquare(width: number, height: number): Square {
  const side = Math.min(width, height);
  return {
    x: Math.floor((width - side) / 2),
    y: Math.floor((height - side) / 2),
    width: side,
    height: side,
  };
}

export async function cutIcon(path: string, cut: IconCut): Promise<CutIcon> {
  const bytes = await readRegularFile(path, readFlags, looksLimits.chosenBytes);
  if (bytes === undefined) return { kind: "refused", sentence: iconRefusals.unreadable };
  if (bytes === "too-large") return { kind: "refused", sentence: iconRefusals.tooLarge };
  const header = readImageHeader(bytes);
  if (header === undefined || (header.type !== "image/png" && header.type !== "image/jpeg")) {
    return { kind: "refused", sentence: iconRefusals.notImage };
  }
  if (header.width * header.height > filesLimits.imagePixels) {
    return { kind: "refused", sentence: iconRefusals.tooManyPixels };
  }
  const png = cut(bytes);
  if (png === undefined || png.length > looksLimits.iconBytes) {
    return { kind: "refused", sentence: iconRefusals.notImage };
  }
  return { kind: "icon", png };
}

export async function saveIcon(home: string, projectId: string, png: Buffer): Promise<void> {
  await mkdir(join(home, iconsFolder), { recursive: true, mode: 0o700 });
  await writeFileAtomically(iconFile(home, projectId), png);
}

export async function readIcon(home: string, projectId: string): Promise<string | null> {
  const bytes = await readRegularFile(
    iconFile(home, projectId),
    readFlags | noFollow,
    looksLimits.iconBytes,
  );
  return bytes === undefined || bytes === "too-large" ? null : bytes.toString("base64");
}

export async function deleteIcon(home: string, projectId: string): Promise<void> {
  try {
    await unlink(iconFile(home, projectId));
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

export async function iconIds(home: string): Promise<string[]> {
  const ids: string[] = [];
  let folder;
  try {
    folder = await opendir(join(home, iconsFolder));
  } catch (error) {
    if (isMissing(error)) return ids;
    throw error;
  }
  let seen = 0;
  for await (const entry of folder) {
    seen += 1;
    const id = iconName.exec(entry.name)?.[1];
    if (id !== undefined && entry.isFile()) ids.push(id);
    if (seen >= sweptEntries) break;
  }
  return ids;
}
