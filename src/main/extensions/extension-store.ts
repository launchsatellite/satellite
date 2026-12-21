import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import {
  isMissing,
  isSafeFileName,
  nonBlocking,
  noFollow,
  readUpTo,
} from "../platform/file-system.ts";
import { resolveInside } from "../platform/paths.ts";
import { writeFileAtomically } from "../state/json-file.ts";
import { extensionsFolder } from "./extension-list.ts";

export interface StorePlace {
  home: string;
  id: string;
  project: string | null;
}

export const storeLimits = { fileBytes: 1_048_576, totalBytes: 52_428_800, files: 1000 };
export const storeName = /^(?=.{1,64}$)[a-z0-9][a-z0-9._-]*\.(?:md|json|txt)$/;
export const sharedFolder = "shared";

function refuse(code: "limit" | "refused", sentence: string): never {
  throw new BridgeFailure(code, sentence);
}

function checkedName(name: string): string {
  if (!storeName.test(name) || !isSafeFileName(name)) {
    refuse(
      "refused",
      "A stored file needs a plain lowercase name ending in .md, .json or .txt, at most 64 characters.",
    );
  }
  return name;
}

export function dataFolder(home: string, id: string): string {
  return join(extensionsFolder(home), id, "data");
}

async function placeFolder(place: StorePlace, make: boolean): Promise<string | undefined> {
  const root = dataFolder(place.home, place.id);
  const below = place.project ?? sharedFolder;
  if (make) await mkdir(join(root, below), { recursive: true, mode: 0o700 });
  return resolveInside(root, below);
}

async function readCapped(file: string): Promise<string | undefined> {
  let handle;
  try {
    handle = await open(file, constants.O_RDONLY | noFollow | nonBlocking);
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw error;
  }
  try {
    const info = await handle.stat();
    if (!info.isFile()) refuse("refused", "That stored name isn't a plain file.");
    const bytes = await readUpTo(handle, storeLimits.fileBytes);
    if (bytes.length > storeLimits.fileBytes) refuse("limit", "That stored file is over 1 MiB.");
    return bytes.toString("utf8");
  } finally {
    await handle.close();
  }
}

function goneAs<T>(value: T): (error: unknown) => T {
  return (error) => {
    if (isMissing(error)) return value;
    throw error;
  };
}

async function usage(root: string, skip: string): Promise<{ files: number; bytes: number }> {
  const total = { files: 0, bytes: 0 };
  const folders = await readdir(root, { withFileTypes: true }).catch(goneAs([]));
  for (const folder of folders.filter((entry) => entry.isDirectory())) {
    const entries = await readdir(join(root, folder.name)).catch(goneAs([]));
    for (const name of entries) {
      const path = join(root, folder.name, name);
      const info = path === skip ? undefined : await lstat(path).catch(goneAs(undefined));
      if (info?.isFile() !== true) continue;
      total.files += 1;
      total.bytes += info.size;
      if (total.files > storeLimits.files) return total;
    }
  }
  return total;
}

export async function storeRead(place: StorePlace, name: string): Promise<string | null> {
  const folder = await placeFolder(place, false);
  if (folder === undefined) return null;
  return (await readCapped(join(folder, checkedName(name)))) ?? null;
}

export async function storeWrite(place: StorePlace, name: string, text: string): Promise<void> {
  checkedName(name);
  const bytes = Buffer.byteLength(text);
  if (bytes > storeLimits.fileBytes) refuse("limit", "A stored file can be 1 MiB at most.");
  const folder = await placeFolder(place, true);
  if (folder === undefined) refuse("refused", "Satellite couldn't keep this extension's files.");
  const root = dataFolder(place.home, place.id);
  const used = await usage(root, join(root, place.project ?? sharedFolder, name));
  if (used.files + 1 > storeLimits.files || used.bytes + bytes > storeLimits.totalBytes) {
    refuse("limit", "This extension's files are full, 1000 files or 50 MiB. Remove some first.");
  }
  await writeFileAtomically(join(folder, name), text);
}

export async function storeList(place: StorePlace): Promise<string[]> {
  const folder = await placeFolder(place, false);
  if (folder === undefined) return [];
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isFile() && storeName.test(entry.name))
    .map((entry) => entry.name)
    .sort()
    .slice(0, storeLimits.files);
}

export async function storeRemove(place: StorePlace, name: string): Promise<void> {
  const folder = await placeFolder(place, false);
  if (folder === undefined) return;
  await unlink(join(folder, checkedName(name))).catch((error: unknown) => {
    if (!isMissing(error)) throw error;
  });
}

export interface StoreQueue {
  <T>(id: string, work: () => Promise<T>): Promise<T>;
  idle(): Promise<void>;
}

export function createStoreQueue(): StoreQueue {
  const tails = new Map<string, Promise<unknown>>();
  const run = <T>(id: string, work: () => Promise<T>): Promise<T> => {
    const ran = (tails.get(id) ?? Promise.resolve()).then(work, work);
    const tail = ran.catch(() => undefined);
    tails.set(id, tail);
    void tail.then(() => {
      if (tails.get(id) === tail) tails.delete(id);
    });
    return ran;
  };
  return Object.assign(run, {
    idle: async () => {
      await Promise.all(tails.values());
    },
  });
}

export function fingerprintOf(text: string | null): string {
  return text === null ? "gone" : createHash("sha256").update(text).digest("hex");
}

export async function storeFingerprint(place: StorePlace, name: string): Promise<string> {
  return fingerprintOf(await storeRead(place, name).catch(() => null));
}
