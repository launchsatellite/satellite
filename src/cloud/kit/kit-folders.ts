import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import type { z } from "zod";

export const home = homedir();
export const kitHome = join(home, ".satellite");
export const sessionsFolder = join(kitHome, "sessions");
export const projectsFolder = join(home, "projects");
export const deckFolder = join(home, "deck");

export function projectFolder(repository: string | null): string {
  return repository === null ? deckFolder : join(projectsFolder, basename(repository));
}

export async function readJson<T>(path: string, schema: z.ZodType<T>): Promise<T | undefined> {
  try {
    const parsed = schema.safeParse(JSON.parse(await readFile(path, "utf8")));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

export async function readExisting<T>(path: string, schema: z.ZodType<T>): Promise<T | undefined> {
  const value = await readJson(path, schema);
  if (value !== undefined || (await stat(path).catch(() => undefined)) === undefined) return value;
  throw new Error("Satellite can't read what this copy holds.");
}

export async function writeJson(path: string, value: unknown): Promise<void> {
  const next = `${path}.${String(process.pid)}`;
  await writeFile(next, JSON.stringify(value), { mode: 0o600 });
  await rename(next, path);
}

export async function makeFolders(): Promise<void> {
  await mkdir(sessionsFolder, { recursive: true, mode: 0o700 });
}

export async function dropFolder(path: string): Promise<void> {
  await rm(path, { recursive: true, force: true });
}
