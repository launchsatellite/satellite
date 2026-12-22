import { z } from "zod";
import { visibleText } from "../visible-text.ts";

export type Manifest = z.output<typeof manifestSchema>;
export type ManifestView = Manifest["views"][number];
export type ManifestRead = { ok: true; manifest: Manifest } | { ok: false; problem: string };

export const manifestFileName = "satellite-extension.json";
export const apiVersion = 1;
export const runtimeFolder = "_satellite";
export const extensionLimits = {
  idChars: 64,
  nameChars: 24,
  titleChars: 24,
  descriptionChars: 140,
  versionChars: 64,
  pageChars: 256,
  iconBytes: 102_400,
  iconBase64Chars: 136_536,
  views: 20,
  wordChars: 1000,
  args: 100,
  manifestBytes: 65_536,
};

const label = "[a-z](?:[a-z0-9-]*[a-z0-9])?";
const idPattern = new RegExp(`^${label}(?:\\.${label})+$`);
export const viewIdPattern = /^[a-z](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
const semverPattern =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*)?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/;
const versionParts = /^(\d+)\.(\d+)\.(\d+)(?:-([^+]+))?/;
const pageSegment = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;
const controlCharacter = /\p{Cc}/u;
const fieldPart = /^[A-Za-z0-9_-]{1,32}$/;

function isPlainText(text: string): boolean {
  return text.trim() === text && visibleText(text) === text;
}

function isFilePath(path: string, ending: string): boolean {
  const segments = path.split("/");
  return (
    path.length <= extensionLimits.pageChars &&
    path.endsWith(ending) &&
    segments[0] !== runtimeFolder &&
    segments.every((segment) => pageSegment.test(segment))
  );
}

export function isPagePath(page: string): boolean {
  return isFilePath(page, ".html");
}

export const extensionId = z.string().max(extensionLimits.idChars).regex(idPattern);
export const extensionVersion = z.string().max(extensionLimits.versionChars).regex(semverPattern);
const shownText = (max: number) => z.string().min(1).max(max).refine(isPlainText);
const word = z
  .string()
  .min(1)
  .max(extensionLimits.wordChars)
  .refine((text) => !controlCharacter.test(text));
const command = z.strictObject({
  command: word,
  args: z.array(word).max(extensionLimits.args),
});
const platform = z.enum(["darwin", "win32", "linux"]);
const view = z.strictObject({
  id: z.string().regex(viewIdPattern),
  title: shownText(extensionLimits.titleChars),
  in: z.enum(["rail", "tab"]),
  page: z.string().refine(isPagePath),
});

export const manifestSchema = z.strictObject({
  apiVersion: z.literal(apiVersion),
  id: extensionId,
  name: shownText(extensionLimits.nameChars),
  version: extensionVersion,
  description: z.string().max(extensionLimits.descriptionChars).refine(isPlainText),
  icon: z
    .string()
    .refine((path) => isFilePath(path, ".png"))
    .optional(),
  platforms: z
    .array(platform)
    .min(1)
    .max(3)
    .refine((list) => new Set(list).size === list.length)
    .optional(),
  views: z
    .array(view)
    .min(1)
    .max(extensionLimits.views)
    .refine((list) => new Set(list.map(({ id }) => id)).size === list.length),
  helper: z
    .union([
      command,
      z
        .strictObject({ darwin: command, win32: command, linux: command })
        .partial()
        .refine((each) => Object.keys(each).length > 0),
    ])
    .optional(),
});

function comparePart(a: string, b: string): number {
  const [aCounts, bCounts] = [/^\d+$/.test(a), /^\d+$/.test(b)];
  if (aCounts !== bCounts) return aCounts ? -1 : 1;
  if (aCounts && a.length !== b.length) return a.length - b.length;
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function isNewerVersion(version: string, than: string): boolean {
  const [, ...ours] = versionParts.exec(version) ?? [];
  const [, ...theirs] = versionParts.exec(than) ?? [];
  const [before, beforeTheirs] = [ours.pop(), theirs.pop()];
  const core = ours.map((part, at) => comparePart(part, theirs[at] ?? "")).find((by) => by !== 0);
  if (core !== undefined) return core > 0;
  if (before === undefined || beforeTheirs === undefined) {
    return before === undefined && beforeTheirs !== undefined;
  }
  const [parts, partsTheirs] = [before.split("."), beforeTheirs.split(".")];
  for (const [at, part] of parts.entries()) {
    const other = partsTheirs[at];
    const by = other === undefined ? 1 : comparePart(part, other);
    if (by !== 0) return by > 0;
  }
  return false;
}

export function tagVersion(tag: string): string | undefined {
  return extensionVersion.safeParse(tag.replace(/^v/i, "")).data;
}

export function readManifest(json: unknown): ManifestRead {
  const declared: unknown =
    typeof json === "object" && json !== null ? Reflect.get(json, "apiVersion") : undefined;
  if (typeof declared === "number" && declared > apiVersion) {
    return { ok: false, problem: "This extension needs a newer Satellite." };
  }
  const parsed = manifestSchema.safeParse(json);
  if (parsed.success) return { ok: true, manifest: parsed.data };
  const [issue] = parsed.error.issues;
  const path = issue?.path.map(String) ?? [];
  const keys = issue?.code === "unrecognized_keys" ? issue.keys : [];
  const field = [...path, ...keys.slice(0, 1)].filter((part) => fieldPart.test(part)).join(".");
  return {
    ok: false,
    problem:
      field === ""
        ? `Satellite can't read its ${manifestFileName}.`
        : `Satellite can't accept ${field} in its ${manifestFileName}.`,
  };
}

export function runsOn(manifest: Manifest, system: string): boolean {
  return manifest.platforms === undefined || manifest.platforms.some((each) => each === system);
}
