import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

export const standInAccountFile = ".stand-in-account.json";
export const standInAccountSchema = z.record(z.string(), z.string());

export function standInAccount(
  variable: string,
  ...fallback: string[]
): Record<string, string> | undefined {
  const set = process.env[variable];
  const folder = set === undefined || set === "" ? join(homedir(), ...fallback) : set;
  try {
    return standInAccountSchema.parse(
      JSON.parse(readFileSync(join(folder, standInAccountFile), "utf8")),
    );
  } catch {
    return undefined;
  }
}
