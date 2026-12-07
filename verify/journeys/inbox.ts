import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { noticeGapMs } from "../../src/main/inbox/notices.ts";
import type { AppSession, RecordedNotice } from "../driver.ts";
import type { Journey } from "../journeys.ts";
import { terminalText } from "../terminal-screen.ts";
import {
  claudePids,
  gone,
  goneTimeoutMs,
  processGone,
  promptTimeoutMs,
  standInInput,
  startClaude,
  stateIs,
  terminalFocused,
  visible,
  waitUntil,
} from "./conditions.ts";

type Shown = { kind: "notice"; title: string; body: string } | { kind: "close" };

const settleMs = noticeGapMs + 1000;
const recorderTimeoutMs = 15_000;
const alphaNotice: Shown = {
  kind: "notice",
  title: "alpha needs you",
  body: "Claude Code is waiting for you in repo.",
};
const closed: Shown = { kind: "close" };
const alphaPixel = "workspace-repo-alpha-status";
const nextNeedKeys = process.platform === "darwin" ? "Meta+J" : "Control+Shift+J";
const commandKeys = process.platform === "darwin" ? "Meta+K" : "Control+Shift+K";
const cleared: RecordedNotice = { kind: "badge", count: 0 };

function shownOf(lines: readonly RecordedNotice[]): Shown[] {
  return lines.flatMap((line) => (line.kind === "notice" || line.kind === "close" ? [line] : []));
}

async function recorderAnswers(
  session: AppSession,
  from: number,
  expected: RecordedNotice[],
  when: string,
): Promise<void> {
  let lines: RecordedNotice[] = [];
  await waitUntil(
    async () => {
      lines = (await session.notices()).slice(from);
      return lines.length >= expected.length;
    },
    recorderTimeoutMs,
    `the notification recorder never answered ${when}, so the journey stops before anything could reach the system`,
  );
  assert.deepEqual(lines, expected, `the recorder held ${JSON.stringify(lines)} ${when}`);
}

async function recorded(
  session: AppSession,
  expected: Shown[],
  when: string,
  timeoutMs = promptTimeoutMs,
): Promise<RecordedNotice[]> {
  let lines: RecordedNotice[] = [];
  await waitUntil(
    async () => {
      lines = await session.notices();
      return shownOf(lines).length >= expected.length;
    },
    timeoutMs,
    () => `${when} the recorder held ${JSON.stringify(shownOf(lines))}`,
  );
  assert.deepEqual(
    shownOf(lines),
    expected,
    `${when} the recorder held ${JSON.stringify(shownOf(lines))}`,
  );
  return lines;
}

async function stillShown(session: AppSession, expected: Shown[], when: string): Promise<void> {
  await delay(settleMs);
  const shown = shownOf(await session.notices());
  assert.deepEqual(shown, expected, `${when} the recorder held ${JSON.stringify(shown)}`);
}

async function select(session: AppSession, name: string): Promise<void> {
  await session.page.getByTestId(`workspace-repo-${name}`).click();
}

async function terminalShows(session: AppSession, text: string, when: string): Promise<void> {
  let read = "";
  await waitUntil(
    async () => {
      read = await terminalText(session.page);
      return read.includes(text);
    },
    promptTimeoutMs,
    () =>
      `the terminal never showed ${JSON.stringify(text)} ${when}, it read ${JSON.stringify(read.slice(-300))}`,
  );
}

async function textIs(session: AppSession, testId: string, expected: string, when: string) {
  const element = session.page.getByTestId(testId);
  let read = "";
  await waitUntil(
    async () => {
      read = (await element.count()) === 0 ? "" : (await element.innerText()).trim();
      return read === expected;
    },
    promptTimeoutMs,
    () => `${testId} read ${JSON.stringify(read)} instead of ${JSON.stringify(expected)} ${when}`,
  );
}

async function textHolds(session: AppSession, testId: string, expected: string) {
  const element = session.page.getByTestId(testId);
  let read = "";
  await waitUntil(
    async () => {
      read = (await element.count()) === 0 ? "" : (await element.innerText()).trim();
      return read.startsWith(expected);
    },
    promptTimeoutMs,
    () => `${testId} read ${JSON.stringify(read)}, not starting ${JSON.stringify(expected)}`,
  );
}

async function attributeIs(
  session: AppSession,
  testId: string,
  name: string,
  when: string,
): Promise<void> {
  const element = session.page.getByTestId(testId);
  await waitUntil(
    async () => (await element.getAttribute(name)) === "true",
    promptTimeoutMs,
    `${testId} had no ${name} ${when}`,
  );
}

async function prompt(session: AppSession, name: string): Promise<void> {
  const before = (await session.standInEvents()).length;
  await session.page.keyboard.type("one");
  await session.page.keyboard.press("Enter");
  await stateIs(session, `workspace-repo-${name}-status`, "working", `after ${name}'s prompt`);
  const received = await standInInput(session, before);
  assert.equal(received, "one\r", `${name}'s stand-in received ${JSON.stringify(received)}`);
}

async function firstNeed(session: AppSession): Promise<void> {
  await textIs(session, "inbox-count", "0", "at launch");
  await select(session, "alpha");
  await startClaude(session, 1);
  await prompt(session, "alpha");
  await session.page.keyboard.press("Enter");
  await terminalShows(session, "Allow Bash for both", "after alpha's second Enter");
  await stateIs(session, "workspace-repo-alpha-status", "needs-you", "after alpha asked");
  await select(session, "beta");
  await visible(session, "inbox-repo-alpha", "with beta selected");
  await textIs(session, "inbox-count", "1", "with alpha asking");
  await recorded(session, [alphaNotice], "after alpha asked,");
  await stillShown(session, [alphaNotice], "after a permission notice and a helper asked,");
}

async function openFromAgents(session: AppSession): Promise<void> {
  await session.page.getByTestId("open-agents").click();
  await textHolds(
    session,
    "agent-repo-alpha-1",
    "alpha\nrepo · Claude Code\nClaude Code needs you",
  );
  await session.page.keyboard.press("Enter");
  await attributeIs(
    session,
    "workspace-repo-alpha",
    "aria-current",
    "after opening alpha from Agents",
  );
  await terminalFocused(session);
  await select(session, "beta");
}

async function goToWhatNeedsYou(session: AppSession): Promise<void> {
  await session.page.keyboard.press(nextNeedKeys);
  await attributeIs(session, "workspace-repo-alpha", "aria-current", "after Go to what needs you");
  await terminalShows(session, "Allow Bash for both", "on the tab Go to what needs you opened");
  await terminalFocused(session);
  await select(session, "beta");
}

async function widths(session: AppSession): Promise<number[]> {
  return (await session.standInEvents()).flatMap((event) =>
    event.type === "resize" && typeof event.cols === "number" ? [event.cols] : [],
  );
}

async function runCommand(session: AppSession, query: string, testId: string): Promise<void> {
  await session.page.keyboard.press(commandKeys);
  await session.page.getByTestId("palette-input").fill(query);
  await visible(session, testId, "in the command menu");
  await session.page.keyboard.press("Enter");
}

async function cardsTurnOff(session: AppSession): Promise<void> {
  await visible(session, "answer-card", "with alpha asking while beta is selected");
  await textHolds(session, "answer-card-open", "alpha");
  await runCommand(session, "answer cards off", "command-answer-cards-off");
  await gone(session, "answer-card", "with answer cards off");
  await textIs(session, "inbox-count", "1", "with answer cards off");
  await runCommand(session, "answer cards on", "command-answer-cards-on");
  await visible(session, "answer-card", "with answer cards on again");
}

async function answerInCard(session: AppSession): Promise<void> {
  const [full = 0] = (await widths(session)).slice(-1);
  await session.page.getByTestId("answer-card-open").click();
  let read = "";
  await waitUntil(
    async () => {
      read = await terminalText(session.page, "answer-card-terminal");
      return read.includes("Allow Bash for both");
    },
    promptTimeoutMs,
    () => `the answer card never showed alpha's question, it read ${JSON.stringify(read)}`,
  );
  await waitUntil(
    async () => ((await widths(session)).at(-1) ?? full) < full,
    promptTimeoutMs,
    `alpha's terminal was never fitted to the card from ${String(full)} columns`,
  );
  await session.page.keyboard.press("y");
  await visible(session, "answer-card-done", "after allowing in the card");
  await attributeIs(session, "workspace-repo-beta", "aria-current", "after answering in the card");
  await gone(session, "answer-card-done", "after Back to work");
}

async function openAndAnswer(session: AppSession): Promise<void> {
  await session.page.getByTestId("inbox-repo-alpha").click();
  await attributeIs(session, "workspace-repo-alpha", "aria-current", "after opening alpha");
  await terminalShows(session, "Allow Bash for both", "on the tab the inbox opened");
  await terminalFocused(session);
  await select(session, "beta");
  await answerInCard(session);
  await session.mark("beta-shown");
  await gone(session, "inbox-repo-alpha", "after alpha was answered");
  await textIs(session, "inbox-count", "0", "after alpha was answered");
  await recorded(session, [alphaNotice, closed], "after alpha was answered,");
}

async function doneUntilSeen(session: AppSession): Promise<void> {
  await stateIs(session, alphaPixel, "done", "after alpha finished while beta was shown");
  await textIs(session, "inbox-count", "0", "with alpha done");
  await session.page.getByTestId("open-agents").click();
  await textHolds(session, "agent-repo-alpha-1", "alpha\nrepo · Claude Code\nDone");
  await stateIs(session, alphaPixel, "done", "with Agents covering the centre");
  await session.page.keyboard.press("Enter");
  await attributeIs(session, "workspace-repo-alpha", "aria-current", "after opening alpha done");
  await stateIs(session, alphaPixel, "idle", "once alpha was opened");
  await terminalFocused(session);
  let seen: number[] = [];
  await waitUntil(
    async () => {
      seen = await widths(session);
      const card = seen.indexOf(Math.min(...seen));
      return card > 0 && (seen.at(-1) ?? 0) >= Math.max(...seen.slice(0, card));
    },
    promptTimeoutMs,
    () =>
      `alpha's terminal never returned to its full width from before the card once opened, its widths ${JSON.stringify(seen)}`,
  );
}

async function keptAfterRestart(session: AppSession): Promise<void> {
  await session.page.keyboard.press("Enter");
  await terminalShows(session, "Allow Bash again", "after alpha's next Enter");
  await textIs(session, "inbox-count", "1", "with alpha asking again");
  await recorded(session, [alphaNotice, closed, alphaNotice], "after alpha asked again,");
  const pids = await claudePids(session);
  const before = (await session.notices()).length;
  await session.relaunch();
  await recorderAnswers(
    session,
    before,
    [cleared, closed, cleared],
    "after quitting with alpha asking and launching again",
  );
  await waitUntil(
    () => pids.every(processGone),
    goneTimeoutMs,
    () =>
      `the stand-ins ${JSON.stringify(pids.filter((pid) => !processGone(pid)))} outlived the restart`,
  );
  await waitUntil(
    async () => (await claudePids(session)).length === pids.length + 1,
    promptTimeoutMs,
    "alpha did not resume by itself after the restart",
  );
  await terminalShows(session, "Resumed session", "in alpha after the restart");
  await session.page.getByTestId("terminal").locator("textarea").focus();
  await prompt(session, "alpha");
  await session.page.keyboard.press("Enter");
  await terminalShows(session, "Allow Bash for both", "in alpha after the restart");
  await visible(session, "inbox-repo-alpha", "with alpha asking after the restart");
  await textIs(session, "inbox-count", "1", "with alpha asking after the restart");
}

async function dismissed(session: AppSession): Promise<void> {
  await select(session, "beta");
  await visible(session, "answer-card", "with alpha asking after the restart");
  const before = (await session.notices()).length;
  await session.page.getByTestId("answer-card-dismiss").click();
  await gone(session, "answer-card", "after Dismiss");
  await gone(session, "inbox-repo-alpha", "after Dismiss");
  await textIs(session, "inbox-count", "0", "after Dismiss");
  await recorderAnswers(session, before, [cleared, closed], "after Dismiss");
}

export const inboxJourney: Journey = {
  name: "inbox",
  scenario: "inbox",
  async run(session) {
    await recorderAnswers(session, 0, [cleared], "at launch");
    await firstNeed(session);
    await cardsTurnOff(session);
    await openFromAgents(session);
    await goToWhatNeedsYou(session);
    await openAndAnswer(session);
    await doneUntilSeen(session);
    await keptAfterRestart(session);
    await dismissed(session);
  },
};
