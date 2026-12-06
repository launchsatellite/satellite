import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { extensionLimits } from "../../shared/extensions/manifest.ts";
import { nonBlocking, noFollow, readUpTo } from "../platform/file-system.ts";
import { resolveInside } from "../platform/paths.ts";

export type ShrinkIcon = (png: Buffer) => Buffer | undefined;

export const extensionIconSide = 64;
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const smallestSide = 64;
const largestSide = 1024;

function squareSide(bytes: Buffer): number | undefined {
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(pngSignature)) return undefined;
  if (bytes.toString("latin1", 12, 16) !== "IHDR") return undefined;
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  return width === height ? width : undefined;
}

export async function readIcon(
  folder: string,
  path: string,
  shrink: ShrinkIcon,
): Promise<string | null> {
  const file = await resolveInside(folder, path);
  const handle =
    file === undefined
      ? undefined
      : await open(file, constants.O_RDONLY | noFollow | nonBlocking).catch(() => undefined);
  if (handle === undefined) return null;
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > extensionLimits.iconBytes) return null;
    const bytes = await readUpTo(handle, extensionLimits.iconBytes);
    const side = squareSide(bytes);
    if (bytes.length > extensionLimits.iconBytes || side === undefined) return null;
    if (side < smallestSide || side > largestSide) return null;
    return shrink(bytes)?.toString("base64") ?? null;
  } catch {
    return null;
  } finally {
    await handle.close();
  }
}
