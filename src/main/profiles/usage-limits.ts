import { z } from "zod";
import type { UsageLimit, UsageLimits } from "../../shared/bridge-contract.ts";
import { profileTools, type ProfileTool } from "../../shared/profiles.ts";
import { runTool } from "../platform/tools.ts";
import { atLeast, versionNumber } from "../tools/tool-version.ts";
import { askAppServer, type AskInTurn } from "./account-asks.ts";
import { folderVariables, type Overlay } from "./profile-environment.ts";
import { yourFolders, type YourFolders } from "./your-folders.ts";

interface LimitsReaderOptions {
  home: string;
  version: string;
  inTurn: AskInTurn;
  folders?: () => Promise<Pick<YourFolders, ProfileTool>>;
  now?: () => number;
}
interface Kept {
  at: number;
  running: boolean;
  answer: Promise<UsageLimits | null>;
}

const keepMs = 60_000;
const claudeTimeoutMs = 60_000;
const appServerTimeoutMs = 20_000;
const outputLimit = 64 * 1024;
const claudeMinimum = [2, 1, 354];
const hoursMinutes = 5 * 60;
const weekMinutes = 7 * 24 * 60;
const dayMs = 24 * 60 * 60 * 1000;
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const usageArgs = [
  "-p",
  "/usage",
  "--safe-mode",
  "--setting-sources",
  "user",
  "--no-session-persistence",
  "--output-format",
  "json",
];
const claudeAnswer = z.looseObject({
  type: z.literal("result"),
  is_error: z.boolean(),
  num_turns: z.number(),
  total_cost_usd: z.number(),
  result: z.string().optional(),
});
const codexWindow = z
  .looseObject({
    usedPercent: z.number(),
    windowDurationMins: z.number().nullish(),
    resetsAt: z.number().nullish(),
  })
  .nullish();
const codexAnswer = z.looseObject({
  rateLimits: z.looseObject({ primary: codexWindow, secondary: codexWindow }),
});

function limitOf(used: number, resets: number | null): UsageLimit {
  return { used: Math.min(100, Math.max(0, Math.floor(used))), resets };
}

function limitsOf(hours: UsageLimit | null, week: UsageLimit | null): UsageLimits | null {
  return hours === null && week === null ? null : { hours, week };
}

function resetTime(text: string, now: number): number | null {
  const found =
    /^(?<month>[A-Z][a-z]{2}) (?<day>\d{1,2})(?:, \d{4})? at (?<hour>\d{1,2})(?::(?<minute>\d{2}))?(?<half>am|pm) \((?<zone>[^)]+)\)$/u.exec(
      text,
    )?.groups;
  if (found === undefined) return null;
  const month = months.indexOf(found["month"] ?? "");
  const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (month === -1 || found["zone"] !== zone) return null;
  const hour = (Number(found["hour"]) % 12) + (found["half"] === "pm" ? 12 : 0);
  const year = new Date(now).getFullYear();
  const times = [year - 1, year, year + 1].map((each) =>
    new Date(each, month, Number(found["day"]), hour, Number(found["minute"] ?? 0)).getTime(),
  );
  return times.find((time) => time > now - dayMs && time < now + 8 * dayMs) ?? null;
}

function claudeLimit(text: string, name: string, now: number): UsageLimit | null {
  const line = text.split("\n").find((each) => each.startsWith(`${name}: `));
  const used = /^(\d{1,3})% used(?: ·|$)/u.exec(line?.slice(name.length + 2) ?? "")?.[1];
  if (line === undefined || used === undefined) return null;
  const resets = / · resets (.+)$/u.exec(line)?.[1];
  return limitOf(Number(used), resets === undefined ? null : resetTime(resets, now));
}

export function parseClaudeUsage(
  stdout: string,
  now: number,
): UsageLimits | null | "reached-model" {
  let printed: unknown;
  try {
    printed = JSON.parse(stdout);
  } catch {
    return null;
  }
  const answer = claudeAnswer.safeParse(Array.isArray(printed) ? printed.at(-1) : printed);
  if (!answer.success) return null;
  const { is_error: failed, num_turns: turns, total_cost_usd: cost, result = "" } = answer.data;
  if (turns > 0 || cost > 0) return "reached-model";
  if (failed) return null;
  return limitsOf(
    claudeLimit(result, "Current session", now),
    claudeLimit(result, "Current week (all models)", now),
  );
}

export function parseCodexLimits(result: unknown): UsageLimits | null {
  const answer = codexAnswer.safeParse(result);
  if (!answer.success) return null;
  const { primary, secondary } = answer.data.rateLimits;
  const lasting = (minutes: number) => {
    const found = [primary, secondary].find((each) => each?.windowDurationMins === minutes);
    if (found === undefined || found === null) return null;
    return limitOf(found.usedPercent, found.resetsAt == null ? null : found.resetsAt * 1000);
  };
  return limitsOf(lasting(hoursMinutes), lasting(weekMinutes));
}

export function createLimitsReader({
  home,
  version,
  inTurn,
  folders = yourFolders,
  now = Date.now,
}: LimitsReaderOptions): {
  read(tool: ProfileTool, overlay: Overlay, fresh?: boolean): Promise<UsageLimits | null>;
  forget(overlay: Overlay): Promise<void>;
} {
  const kept = new Map<string, Kept>();
  let claudeStopped = false;
  const claude = async (overlay: Overlay): Promise<UsageLimits | null> => {
    if (claudeStopped) return null;
    const options = { overlay, cwd: home, asSession: true, outputLimit };
    const installed = await runTool("claude", ["--version"], options);
    if (installed?.exitCode !== 0) return null;
    if (!atLeast(versionNumber(installed.stdout), claudeMinimum)) return null;
    const run = await runTool("claude", usageArgs, { ...options, timeoutMs: claudeTimeoutMs });
    const limits = run === undefined ? null : parseClaudeUsage(run.stdout, now());
    if (limits !== "reached-model") return limits;
    claudeStopped = true;
    console.error("Claude Code's usage answer reached the model, so Satellite stops asking");
    return null;
  };
  const codex = async (overlay: Overlay): Promise<UsageLimits | null> =>
    parseCodexLimits(
      await askAppServer(overlay, "account/rateLimits/read", undefined, {
        home,
        version,
        timeoutMs: appServerTimeoutMs,
      }),
    );
  const asks = { claude, codex };
  const folderOf = async (tool: ProfileTool, overlay: Overlay) =>
    overlay.set[folderVariables[tool]] ?? (await folders())[tool];
  return {
    async forget(overlay) {
      for (const tool of profileTools) {
        kept.delete(JSON.stringify([tool, await folderOf(tool, overlay)]));
      }
    },
    async read(tool, overlay, fresh = false) {
      const folder = await folderOf(tool, overlay);
      const key = JSON.stringify([tool, folder]);
      const last = kept.get(key);
      if (last?.running) return last.answer;
      if (!fresh && last !== undefined && now() - last.at < keepMs) return last.answer;
      const answer = inTurn(tool, folder, () => asks[tool](overlay)).catch((error: unknown) => {
        console.error(error instanceof Error ? error.message : "A usage limits check failed");
        return null;
      });
      for (const [other, { at, running }] of kept) {
        if (!running && now() - at >= keepMs) kept.delete(other);
      }
      const mine: Kept = { at: now(), running: true, answer };
      kept.set(key, mine);
      void answer.then(() => {
        mine.running = false;
      });
      return answer;
    },
  };
}
