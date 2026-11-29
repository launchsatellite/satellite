import assert from "node:assert/strict";
import { readProcessTable } from "../../src/main/platform/process-table.ts";
import type { AppSession } from "../driver.ts";
import type { Journey } from "../journeys.ts";
import { terminalText } from "../terminal-screen.ts";
import {
  claudePids,
  hooksAnswered,
  processGone,
  promptTimeoutMs,
  startClaude,
  stateIs,
  visible,
  waitUntil,
} from "./conditions.ts";

const unexpected = "Claude Code stopped unexpectedly. The workspace and its changes are safe.";
const launchIsPastMs = 2500;
const survivorTimeoutMs = 45_000;
const stubbornMs = 60_000;

async function select(session: AppSession, name: string): Promise<void> {
  await session.page.getByTestId(`workspace-repo-${name}`).click();
}

async function shows(session: AppSession, text: string, when: string): Promise<void> {
  await waitUntil(
    async () => (await terminalText(session.page)).includes(text),
    promptTimeoutMs,
    `the terminal never showed "${text}" ${when}`,
  );
}

async function startPrompted(session: AppSession, name: string, count: number): Promise<number> {
  await select(session, name);
  const pid = await startClaude(session, count);
  await session.page.keyboard.press("Enter");
  await waitUntil(
    async () => (await hooksAnswered(session, "Stop")) === count,
    promptTimeoutMs,
    `the prompt in ${name} reached no hook`,
  );
  await stateIs(session, "session-tab-1", "done", `in ${name} after its prompt`);
  return pid;
}

async function hostOf(session: AppSession, pids: readonly number[]): Promise<number> {
  const parents = (await session.standInEvents()).flatMap((event) =>
    event.type === "start" && event.parent !== undefined && pids.includes(event.pid)
      ? [event.parent]
      : [],
  );
  assert.equal(parents.length, pids.length, "a stand-in logged no parent");
  assert.equal(new Set(parents).size, 1, "the sessions have different terminal processes");
  return parents[0] ?? 0;
}

async function endTerminalProcess(session: AppSession, pids: readonly number[]): Promise<number> {
  const host = await hostOf(session, pids);
  const table = new Map((await readProcessTable()).map((entry) => [entry.pid, entry]));
  for (const pid of pids) {
    assert.equal(table.get(pid)?.parent, host, "a stand-in no longer runs in that process");
  }
  assert.notEqual(host, session.pid, "Satellite itself runs the terminals");
  const above = new Set<number>();
  for (let at = table.get(host); at !== undefined && !above.has(at.pid);) {
    above.add(at.pid);
    at = table.get(at.parent);
  }
  assert.ok(session.pid !== undefined && above.has(session.pid), "Satellite didn't start it");
  process.kill(host, "SIGKILL");
  return host;
}

async function resume(session: AppSession, count: number): Promise<number> {
  const { page } = session;
  await waitUntil(
    async () => {
      if (await page.getByTestId("resume-session").isVisible()) return true;
      const check = page.getByTestId("check-again");
      if (await check.isVisible()) await check.click();
      return false;
    },
    survivorTimeoutMs,
    "the held conversation was never offered to resume",
  );
  assert.equal((await claudePids(session)).length, count - 1, "a session started by itself");
  await page.getByTestId("resume-session").click();
  await shows(session, "Resumed session", "after a click on Resume session");
  const pid = (await claudePids(session))[count - 1];
  assert.ok(pid !== undefined, "the resumed stand-in logged no start");
  return pid;
}

async function closeTab(session: AppSession): Promise<void> {
  await session.page.locator('[data-testid^="close-session-"]').first().click();
}

async function run(session: AppSession): Promise<void> {
  const { page } = session;
  const plain = await startPrompted(session, "beta", 1);
  const stubborn = await startPrompted(session, "alpha", 2);
  const stubbornAt = performance.now();
  await page.keyboard.type("stubborn");
  await shows(session, "stays", "once told to be stubborn");
  await waitUntil(
    () => performance.now() - stubbornAt > launchIsPastMs,
    launchIsPastMs * 2,
    "the launches were never in the past",
  );
  const child = (await session.standInEvents()).find((event) => event.type === "child");
  assert.ok(child?.type === "child", "the stubborn stand-in logged no child");
  const host = await endTerminalProcess(session, [stubborn, plain]);
  await shows(session, unexpected, "in alpha after the crash");
  await select(session, "beta");
  await shows(session, unexpected, "in beta after the crash");
  await visible(session, "app-window", "after the crash");
  await waitUntil(
    () => [stubborn, plain, child.pid].every(processGone),
    survivorTimeoutMs,
    () =>
      `after the crash these were still there, ${[stubborn, plain, child.pid].filter((pid) => !processGone(pid)).join(", ")}`,
  );
  assert.ok(
    process.platform === "win32" || performance.now() - stubbornAt < stubbornMs,
    "the stubborn stand-in had time to end by itself",
  );
  await closeTab(session);
  const first = await resume(session, 3);
  await select(session, "alpha");
  await closeTab(session);
  const second = await resume(session, 4);
  assert.notEqual(await hostOf(session, [first, second]), host, "the ended process came back");
}

export const crashJourney: Journey = { name: "crash", scenario: "crash", run };
