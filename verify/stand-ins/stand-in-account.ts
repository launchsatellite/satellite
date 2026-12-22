import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { consoleVariable, profileTools, signInVariables } from "../../src/shared/profiles.ts";

export const standInAccountFile = ".stand-in-account.json";
export const standInAccountSchema = z.record(z.string(), z.string());

const folderVariables = ["CLAUDE_CONFIG_DIR", consoleVariable, "CODEX_HOME"];
const placeVariables = ["SATELLITE_PROJECT", "SATELLITE_WORKSPACE", "SATELLITE_PORT"];

function standInFolder(variable: string, fallback: string[]): string {
  const set = process.env[variable];
  return set === undefined || set === "" ? join(homedir(), ...fallback) : set;
}

export function standInAccount(
  variable: string,
  ...fallback: string[]
): Record<string, string> | undefined {
  try {
    return standInAccountSchema.parse(
      JSON.parse(readFileSync(join(standInFolder(variable, fallback), standInAccountFile), "utf8")),
    );
  } catch {
    return undefined;
  }
}

export function signInStandIn(
  account: Record<string, string>,
  variable: string,
  ...fallback: string[]
): void {
  writeFileSync(
    join(standInFolder(variable, fallback), standInAccountFile),
    JSON.stringify(account),
  );
  process.stdout.write("Signed in.\n");
}

export function profileEnvironment(): {
  folders: Record<string, string>;
  signIn: string[];
  place: Record<string, string>;
} {
  const present = (name: string) => {
    const value = process.env[name];
    return value !== undefined && value !== "";
  };
  return {
    folders: Object.fromEntries(
      folderVariables.flatMap((name) => {
        const value = process.env[name];
        return value === undefined || value === "" ? [] : [[name, value]];
      }),
    ),
    signIn: profileTools.flatMap((tool) => signInVariables[tool].filter(present)),
    place: Object.fromEntries(
      placeVariables.flatMap((name) => {
        const value = process.env[name];
        return value === undefined ? [] : [[name, value]];
      }),
    ),
  };
}
