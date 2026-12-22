import { lstat, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import {
  extensionId,
  extensionLimits,
  extensionVersion,
} from "../../shared/extensions/manifest.ts";
import { githubRepository, releaseTag } from "../../shared/extensions/official.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import { isMissing } from "../platform/file-system.ts";
import { isFullyQualified } from "../platform/paths.ts";
import { createJsonWriter, readJsonFile, type JsonReadOutcome } from "../state/json-file.ts";

export type ExtensionEntry = z.output<typeof entrySchema>;
export type ExtensionSource = ExtensionEntry["source"];
export interface ExtensionList {
  entries(): Promise<readonly ExtensionEntry[]>;
  notice(): Promise<string | null>;
  change(next: (entries: readonly ExtensionEntry[]) => ExtensionEntry[]): Promise<void>;
  flush(): Promise<void>;
}

const fileVersion = 2;
export const installedLimit = 50;
const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const sourceSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("github"),
    repository: githubRepository,
    tag: releaseTag,
    sha256,
  }),
  z.strictObject({
    kind: z.literal("folder"),
    path: z
      .string()
      .max(4096)
      .refine((path) => isFullyQualified(path)),
  }),
]);
const entryFields = {
  id: extensionId,
  source: sourceSchema,
  version: extensionVersion,
  on: z.boolean(),
};
const entrySchema = z.strictObject({
  ...entryFields,
  approved: z
    .strictObject({
      command: z
        .array(z.string().max(extensionLimits.wordChars))
        .min(1)
        .max(extensionLimits.args + 1),
      sha256: sha256.nullable(),
    })
    .nullable(),
});
const distinctIds = (list: readonly { id: string }[]) =>
  new Set(list.map(({ id }) => id)).size === list.length;
const fileSchema = z.union([
  z.strictObject({
    version: z.literal(fileVersion),
    extensions: z.array(entrySchema).max(installedLimit).refine(distinctIds),
  }),
  z
    .strictObject({
      version: z.literal(1),
      extensions: z
        .array(
          z.strictObject({
            ...entryFields,
            approved: z.array(z.string().max(extensionLimits.wordChars)).max(101).nullable(),
          }),
        )
        .max(installedLimit)
        .refine(distinctIds),
    })
    .transform(({ extensions }) => ({
      version: fileVersion,
      extensions: extensions.map((entry) => ({ ...entry, approved: null })),
    })),
]);
const notices: Record<JsonReadOutcome["kind"], string | null> = {
  read: null,
  missing: null,
  "set-aside":
    "Satellite couldn't read your extensions, so it set that file aside and started with none.",
  "not-moved":
    "Satellite couldn't read your extensions or move them aside, so it shows none and won't save changes to them for now.",
  "not-read":
    "Satellite couldn't open your extensions, so it left the file as it is, shows none and won't save changes to them for now.",
  newer:
    "Your extensions were saved by a newer Satellite, so this one leaves them untouched and shows none until you open that newer version.",
};
const unwritable = new Set<JsonReadOutcome["kind"]>(["not-moved", "not-read", "newer"]);

export function sameSource(a: ExtensionSource, b: ExtensionSource): boolean {
  if (a.kind === "folder" && b.kind === "folder") return a.path === b.path;
  return (
    a.kind === "github" &&
    b.kind === "github" &&
    a.repository.toLowerCase() === b.repository.toLowerCase()
  );
}

export function withEntry(
  entries: readonly ExtensionEntry[],
  entry: ExtensionEntry,
): ExtensionEntry[] {
  const held = entries.find(({ id }) => id === entry.id);
  if (held === undefined) {
    if (entries.length >= installedLimit) {
      throw new BridgeFailure(
        "limit",
        `Satellite keeps ${String(installedLimit)} extensions at most. Remove one first.`,
      );
    }
    return [...entries, entry];
  }
  if (!sameSource(held.source, entry.source)) {
    throw new BridgeFailure(
      "refused",
      `Another extension already uses the id ${entry.id}, so Satellite keeps the one it has.`,
    );
  }
  return entries.map((each) => (each.id === entry.id ? entry : each));
}

export function moved(
  entries: readonly ExtensionEntry[],
  id: string,
  by: -1 | 1,
): ExtensionEntry[] {
  const from = entries.findIndex((entry) => entry.id === id);
  const to = from + by;
  const next = [...entries];
  const [entry] = next.splice(from, 1);
  if (from === -1 || entry === undefined || to < 0 || to > next.length) return [...entries];
  next.splice(to, 0, entry);
  return next;
}

export function extensionsFolder(home: string): string {
  return join(home, "extensions");
}

export function installedFolder(home: string, entry: ExtensionEntry): string {
  return entry.source.kind === "folder"
    ? entry.source.path
    : join(extensionsFolder(home), entry.id, entry.version);
}

export async function discardFolder(folder: string): Promise<void> {
  await rm(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }).catch(
    (error: unknown) => {
      console.error("Satellite could not delete an extension's leftover files", error);
    },
  );
}

export async function discardOtherVersions(home: string, id: string, kept: string): Promise<void> {
  const folder = join(extensionsFolder(home), id);
  const names = await readdir(folder).catch(() => []);
  for (const name of names) {
    if (name === kept || !extensionVersion.safeParse(name).success) continue;
    await discardFolder(join(folder, name));
  }
}

export async function trashInstalled(
  home: string,
  id: string,
  trash: (path: string) => Promise<void>,
): Promise<void> {
  const folder = join(extensionsFolder(home), id);
  try {
    await lstat(folder);
  } catch (error) {
    if (isMissing(error)) return;
    throw new BridgeFailure(
      "failed",
      "Satellite couldn't reach this extension's files. Try again.",
    );
  }
  try {
    await trash(folder);
  } catch (error) {
    console.error(`Satellite could not move ${id} to the Trash`, error);
    throw new BridgeFailure(
      "failed",
      "Satellite couldn't move this extension's files to the Trash, so it kept the extension. Try again.",
    );
  }
}

export function createExtensionList(home: string): ExtensionList {
  const file = join(home, "extensions.json");
  const writer = createJsonWriter(file);
  let loading: Promise<JsonReadOutcome["kind"]> | undefined;
  let current: readonly ExtensionEntry[] = [];
  let noticeGiven = false;
  let queue = Promise.resolve();

  const load = () => {
    loading ??= readJsonFile(
      file,
      fileSchema,
      { version: fileVersion, extensions: [] },
      fileVersion,
    ).then(({ value, outcome }) => {
      current = value.extensions;
      return outcome.kind;
    });
    return loading;
  };

  return {
    async entries() {
      await load();
      return current;
    },
    async notice() {
      const kind = await load();
      const notice = noticeGiven ? null : notices[kind];
      noticeGiven = true;
      return notice;
    },
    change(next) {
      const run = queue.then(async () => {
        const kind = await load();
        if (unwritable.has(kind)) throw new BridgeFailure("refused", notices[kind] ?? "");
        const changed = next(current);
        try {
          await writer.write({ version: fileVersion, extensions: changed });
        } catch (error) {
          console.error("Satellite could not write extensions.json", error);
          throw new BridgeFailure("failed", "Satellite couldn't save your extensions. Try again.");
        }
        current = changed;
      });
      queue = run.catch(() => undefined);
      return run;
    },
    async flush() {
      await queue;
      await writer.flush();
    },
  };
}
