import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runTool, type ToolRun } from "../platform/tools.ts";
import { createTurns } from "./account-asks.ts";
import { emptyOverlay } from "./profile-environment.ts";
import { createStatusReader } from "./profile-status.ts";
import { createLimitsReader, parseClaudeUsage, parseCodexLimits } from "./usage-limits.ts";

vi.mock(import("../platform/tools.ts"), async (original) => ({
  ...(await original()),
  runTool: vi.fn(),
}));

const now = new Date(2026, 11, 22, 16, 0).getTime();
const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
const usage = [
  "You are currently using your subscription to power your Claude Code usage",
  "",
  `Current session: 16% used · 3h 29m of 5h · resets Dec 22 at 7pm (${zone})`,
  `Current week (all models): 53% used · day 3 of 7 · resets Dec 27 at 5:30pm (${zone})`,
  `Current week (Fable): 37% used · resets Dec 27 at 5pm (${zone})`,
  "",
  "  74%  Start fresh when you switch tasks · run /clear",
].join("\n");
const bothLimits = {
  hours: { used: 16, resets: new Date(2026, 11, 22, 19, 0).getTime() },
  week: { used: 53, resets: new Date(2026, 11, 27, 17, 30).getTime() },
};
const folders = () =>
  Promise.resolve({
    claude: "/home/<name>/.claude",
    codex: "/home/<name>/.codex",
    claudeJson: "/home/<name>/.claude.json",
    claudeGiven: "/home/<name>/.claude",
    console: "/home/<name>/.config/anthropic",
  });

function printed(result: string, changes: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type: "result",
    is_error: false,
    num_turns: 0,
    total_cost_usd: 0,
    result,
    ...changes,
  });
}

function ran(stdout: string): ToolRun {
  return { exitCode: 0, stdout, stderr: "" };
}

function answering(version: string, answer: string): void {
  vi.mocked(runTool).mockImplementation((_tool, args) =>
    Promise.resolve(ran(args[0] === "--version" ? `${version} (Claude Code)` : answer)),
  );
}

function usageAsks(): number {
  return vi.mocked(runTool).mock.calls.filter(([, args]) => args.includes("/usage")).length;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.mocked(runTool).mockReset();
});

describe("parseClaudeUsage", () => {
  it("reads the session's and the week's share and reset, and no model's own", () => {
    expect(parseClaudeUsage(printed(usage), now)).toEqual(bothLimits);
  });

  it("finds a reset across the new year", () => {
    const eve = new Date(2026, 11, 30, 12, 0).getTime();
    const text = `Current week (all models): 4% used · resets Jan 2 at 12am (${zone})`;
    const dated = text.replace("Jan 2", "Jan 2, 2027");
    expect(parseClaudeUsage(printed(dated), eve)).toEqual(parseClaudeUsage(printed(text), eve));
    expect(parseClaudeUsage(printed(text), eve)).toEqual({
      hours: null,
      week: { used: 4, resets: new Date(2027, 0, 2, 0, 0).getTime() },
    });
  });

  it("keeps the share and drops a reset it can't read", () => {
    const text = "Current session: 9% used · resets soon";
    expect(parseClaudeUsage(printed(text), now)).toEqual({
      hours: { used: 9, resets: null },
      week: null,
    });
  });

  it("shows nothing for an API key, an error or another shape", () => {
    expect(parseClaudeUsage(printed("Total cost: $0.00"), now)).toBeNull();
    expect(parseClaudeUsage(printed(usage, { is_error: true }), now)).toBeNull();
    expect(parseClaudeUsage(usage, now)).toBeNull();
    expect(parseClaudeUsage(printed("Current session: about 9% used"), now)).toBeNull();
  });
});

describe("parseCodexLimits", () => {
  it("tells the two windows apart by how long they last", () => {
    const week = { usedPercent: 34, windowDurationMins: 10_080, resetsAt: 2_000_000_000 };
    const hours = { usedPercent: 8, windowDurationMins: 300, resetsAt: null };
    expect(parseCodexLimits({ rateLimits: { primary: week, secondary: hours } })).toEqual({
      hours: { used: 8, resets: null },
      week: { used: 34, resets: 2_000_000_000_000 },
    });
    expect(parseCodexLimits({ rateLimits: { primary: null, secondary: null } })).toBeNull();
    expect(parseCodexLimits(undefined)).toBeNull();
  });
});

describe("createLimitsReader", () => {
  it("asks once a minute for one account, and at once when fresh", async () => {
    answering("2.1.354", printed(usage));
    let time = now;
    const reader = createLimitsReader({
      home: tmpdir(),
      version: "0",
      inTurn: createTurns(),
      folders,
      now: () => time,
    });
    expect(await reader.read("claude", emptyOverlay)).toEqual(bothLimits);
    await reader.read("claude", emptyOverlay);
    expect(usageAsks()).toBe(1);
    await Promise.all([1, 2, 3].map(() => reader.read("claude", emptyOverlay, true)));
    expect(usageAsks()).toBe(2);
    time += 60_000;
    await reader.read("claude", emptyOverlay);
    expect(usageAsks()).toBe(3);
    await reader.forget(emptyOverlay);
    await reader.read("claude", emptyOverlay);
    expect(usageAsks()).toBe(4);
  });

  it("never asks a Claude Code older than 2.1.354", async () => {
    answering("2.1.353", printed(usage));
    const reader = createLimitsReader({
      home: tmpdir(),
      version: "0",
      inTurn: createTurns(),
      folders,
    });
    expect(await reader.read("claude", emptyOverlay)).toBeNull();
    expect(usageAsks()).toBe(0);
  });

  it("stops asking once an answer reached the model", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    answering("2.1.354", printed("Here is your usage", { num_turns: 1 }));
    const reader = createLimitsReader({
      home: tmpdir(),
      version: "0",
      inTurn: createTurns(),
      folders,
    });
    expect(await reader.read("claude", emptyOverlay, true)).toBeNull();
    expect(await reader.read("claude", emptyOverlay, true)).toBeNull();
    expect(usageAsks()).toBe(1);
  });

  it("never runs an account check and a limits check of one login together", async () => {
    let running = 0;
    let most = 0;
    vi.mocked(runTool).mockImplementation(async (tool, args) => {
      if (tool === "codex") return { exitCode: 1, stdout: "", stderr: "" };
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      if (args[0] === "--version") return ran("2.1.354");
      return ran(args[0] === "auth" ? JSON.stringify({ loggedIn: true }) : printed(usage));
    });
    const inTurn = createTurns();
    const status = createStatusReader({ home: tmpdir(), version: "0", inTurn, folders });
    const limits = createLimitsReader({ home: tmpdir(), version: "0", inTurn, folders });
    await Promise.all([
      status.read(null, emptyOverlay),
      limits.read("claude", emptyOverlay, true),
      status.read(null, emptyOverlay, true),
    ]);
    expect(most).toBe(1);
  });

  it("ends one app server before the next one starts on the same login", async () => {
    const folder = await mkdtemp(join(tmpdir(), "satellite-app-server-"));
    const file = join(folder, "codex.mjs");
    const log = join(folder, "log");
    await writeFile(
      file,
      `import { appendFileSync } from "node:fs";
      import { createInterface } from "node:readline";
      const note = (word) => appendFileSync(${JSON.stringify(log)}, word + " ");
      note("start");
      process.on("SIGHUP", () => setTimeout(() => { note("end"); process.exit(); }, 200));
      createInterface({ input: process.stdin }).on("line", (line) => {
        const { id } = JSON.parse(line);
        if (id !== undefined) console.log(JSON.stringify({ id, result: {} }));
      });
      setInterval(() => {}, 1000);`,
    );
    vi.stubEnv("SATELLITE_CODEX", JSON.stringify([process.execPath, file]));
    const inTurn = createTurns();
    const reader = createLimitsReader({ home: tmpdir(), version: "0", inTurn, folders });
    await reader.read("codex", emptyOverlay);
    await reader.read("codex", emptyOverlay, true);
    const starts = "start end start end ";
    expect(await readFile(log, "utf8")).toBe(
      process.platform === "win32" ? "start start " : starts,
    );
  });

  it("asks Codex's app server for its limits", async () => {
    const file = join(await mkdtemp(join(tmpdir(), "satellite-app-server-")), "codex.mjs");
    await writeFile(
      file,
      `import { createInterface } from "node:readline";
      createInterface({ input: process.stdin }).on("line", (line) => {
        const { id, method } = JSON.parse(line);
        const primary = { usedPercent: 100, windowDurationMins: 300, resetsAt: 2000000000 };
        const result = method === "account/rateLimits/read" ? { rateLimits: { primary } } : {};
        if (id !== undefined) console.log(JSON.stringify({ id, result }));
      });`,
    );
    vi.stubEnv("SATELLITE_CODEX", JSON.stringify([process.execPath, file]));
    const reader = createLimitsReader({
      home: tmpdir(),
      version: "0",
      inTurn: createTurns(),
      folders,
    });
    expect(await reader.read("codex", emptyOverlay)).toEqual({
      hours: { used: 100, resets: 2_000_000_000_000 },
      week: null,
    });
  });
});
