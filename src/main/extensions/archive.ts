import { constants } from "node:fs";
import { mkdir, open } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { openPromise, type Entry } from "yauzl";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import { isSafeFileName, noFollow } from "../platform/file-system.ts";
import { resolveInside } from "../platform/paths.ts";

export const archiveLimits = { entries: 2000, fileBytes: 20_971_520, totalBytes: 104_857_600 };

const typeBits = 0o170000;
const regularFile = 0o100000;
const folderType = 0o040000;
const ownerRuns = 0o100;

function refuse(sentence: string): never {
  throw new BridgeFailure("refused", `Satellite didn't install this archive. ${sentence}`);
}

function partsOf(entry: Entry): { parts: string[]; folder: boolean; runs: boolean } {
  const folder = entry.fileName.endsWith("/");
  const parts = (folder ? entry.fileName.slice(0, -1) : entry.fileName).split("/");
  if (!parts.every((part) => isSafeFileName(part))) refuse("It holds a name that isn't plain.");
  const mode = entry.externalFileAttributes >>> 16;
  const type = mode & typeBits;
  if (type !== 0 && type !== (folder ? folderType : regularFile)) {
    refuse("It holds a link or something else that isn't a plain file.");
  }
  if (entry.isEncrypted()) refuse("It holds an encrypted file.");
  return { parts, folder, runs: type === regularFile && (mode & ownerRuns) !== 0 };
}

export async function unpackArchive(file: string, into: string): Promise<void> {
  const zip = await openPromise(file, {
    lazyEntries: true,
    autoClose: false,
    strictFileNames: true,
    validateEntrySizes: true,
  }).catch(() => refuse("It isn't a zip file Satellite can read."));
  try {
    if (zip.entryCount > archiveLimits.entries) refuse("It holds more than 2000 entries.");
    let total = 0;
    for await (const entry of zip.eachEntry()) {
      const { parts, folder, runs } = partsOf(entry);
      total += entry.uncompressedSize;
      if (entry.uncompressedSize > archiveLimits.fileBytes) refuse("A file in it is over 20 MiB.");
      if (total > archiveLimits.totalBytes) refuse("Its files come to more than 100 MiB.");
      const above = folder ? parts : parts.slice(0, -1);
      await mkdir(join(into, ...above), { recursive: true });
      const parent = await resolveInside(into, join(".", ...above));
      if (parent === undefined) refuse("A path in it leaves its folder.");
      if (folder) continue;
      const target = join(parent, parts.at(-1) ?? "");
      const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | noFollow;
      const stream = await zip.openReadStreamPromise(entry);
      stream.on("error", () => undefined);
      const handle = await open(target, flags, runs ? 0o755 : 0o644).catch(() => {
        stream.destroy();
        return refuse("It holds the same file twice.");
      });
      await pipeline(stream, handle.createWriteStream());
    }
  } catch (error) {
    if (error instanceof BridgeFailure) throw error;
    refuse("It is damaged or its files don't match their sizes.");
  } finally {
    zip.close();
  }
}
