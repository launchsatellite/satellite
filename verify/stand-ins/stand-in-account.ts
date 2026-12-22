import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { consoleVariable, profileTools, signInVariables } from "../../src/shared/profiles.ts";

export const standInAccountFile = ".stand-in-account.json";
export const standInAccountSchema = z.record(z.string(), z.string());

type Account = Record<string, string>;

const hoursResetMs = 2 * 60 * 60 * 1000;
const weekResetMs = 4 * 24 * 60 * 60 * 1000;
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

function used(account: Account | undefined, key: string): number | undefined {
  const value = account?.[key];
  return value === undefined ? undefined : Number(value);
}

function claudeReset(at: number): string {
  const date = new Date(at);
  const month = date.toLocaleDateString("en-US", { month: "short" });
  const hour = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  const time = hour.replace(/\s/gu, "").toLowerCase();
  return `${month} ${String(date.getDate())} at ${time} (${zone})`;
}

export function standInClaudeUsage(account: Account | undefined): Record<string, unknown> {
  const [hours, week] = [used(account, "hours"), used(account, "week")];
  const line = (name: string, share: number | undefined, resetMs: number) =>
    share === undefined
      ? []
      : [`${name}: ${String(share)}% used · resets ${claudeReset(Date.now() + resetMs)}`];
  const lines = [
    ...line("Current session", hours, hoursResetMs),
    ...line("Current week (all models)", week, weekResetMs),
  ];
  return {
    type: "result",
    is_error: false,
    num_turns: 0,
    total_cost_usd: 0,
    result: ["You are currently using your subscription", "", ...lines].join("\n"),
  };
}

export function standInCodexLimits(account: Account | undefined): Record<string, unknown> {
  const span = (share: number | undefined, windowDurationMins: number, resetMs: number) =>
    share === undefined
      ? null
      : {
          usedPercent: share,
          windowDurationMins,
          resetsAt: Math.floor((Date.now() + resetMs) / 1000),
        };
  return {
    rateLimits: {
      primary: span(used(account, "hours"), 300, hoursResetMs),
      secondary: span(used(account, "week"), 10_080, weekResetMs),
    },
  };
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
