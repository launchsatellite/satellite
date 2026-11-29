import assert from "node:assert/strict";
import { join } from "node:path";
import type { AppSession, RecordedNotice } from "../driver.ts";
import type { Journey } from "../journeys.ts";
import {
  gone,
  hooksAnswered,
  openPanel,
  promptTimeoutMs,
  standInInput,
  startClaude,
  stateIs,
  terminalFocused,
  visible,
  waitUntil,
} from "./conditions.ts";

const showMs = 15_000;
const noticeBody = "The pull request needs you in repo.";
const alphaNotice = { kind: "notice", title: "alpha needs you", body: noticeBody } as const;
const closed = { kind: "close" } as const;

function alphaFolder(session: AppSession): string {
  return join(session.home, "worktrees", "repo", "alpha");
}

function shownOf(lines: readonly RecordedNotice[]) {
  return lines.flatMap((line) => (line.kind === "notice" || line.kind === "close" ? [line] : []));
}

async function select(session: AppSession, name: string): Promise<void> {
  await session.page.getByTestId(`workspace-repo-${name}`).click();
}

async function attributeIs(
  session: AppSession,
  testId: string,
  name: string,
  expected: string,
  when: string,
): Promise<void> {
  const element = session.page.getByTestId(testId);
  let read: string | null = null;
  await waitUntil(
    async () => {
      read = (await element.count()) === 0 ? null : await element.getAttribute(name);
      return read === expected;
    },
    showMs,
    () => `${testId} ${name} read ${JSON.stringify(read)} instead of ${expected} ${when}`,
  );
}

async function textHolds(
  session: AppSession,
  testId: string,
  expected: string,
  when: string,
): Promise<void> {
  const element = session.page.getByTestId(testId);
  let read = "";
  await waitUntil(
    async () => {
      read = (await element.count()) === 0 ? "" : (await element.innerText()).trim();
      return read.includes(expected);
    },
    showMs,
    () => `${testId} read ${JSON.stringify(read.slice(0, 200))} without ${expected} ${when}`,
  );
}

async function ghEvents(session: AppSession) {
  return (await session.standInEvents()).flatMap((event) =>
    event.type === "start" && event.tool === "gh" ? [event] : [],
  );
}

async function endTurn(session: AppSession, typed: boolean): Promise<void> {
  const stops = await hooksAnswered(session, "Stop");
  await session.page.getByTestId("terminal").locator("textarea").focus();
  await terminalFocused(session);
  if (typed) await session.page.keyboard.type("one");
  await session.page.keyboard.press("Enter");
  await waitUntil(
    async () => (await hooksAnswered(session, "Stop")) > stops,
    promptTimeoutMs,
    "the stand-in ended no turn",
  );
}

async function inboxReads(session: AppSession, sentence: string, when: string): Promise<void> {
  await visible(session, "inbox-repo-alpha", when);
  await attributeIs(session, "inbox-repo-alpha", "data-reason", "pull-request", when);
  await textHolds(session, "inbox-repo-alpha-reason", sentence, when);
}

async function rowGone(session: AppSession, when: string): Promise<void> {
  await gone(session, "inbox-repo-alpha", when);
}

async function showReady(session: AppSession): Promise<void> {
  await openPanel(session, "ready", "to read it");
}

async function openCard(session: AppSession): Promise<void> {
  await showReady(session);
  await visible(session, "ready-card", "after opening Ready");
}

async function sends(session: AppSession, testId: string, expected: string): Promise<string> {
  const from = (await session.standInEvents()).length;
  await session.page.getByTestId(testId).click();
  let typed = "";
  await waitUntil(
    async () => {
      typed = await standInInput(session, from);
      return typed.includes(expected);
    },
    showMs,
    () => `${testId} typed ${JSON.stringify(typed.slice(0, 200))} without ${expected}`,
  );
  return typed;
}

async function startedClaude(session: AppSession): Promise<void> {
  await select(session, "alpha");
  await startClaude(session, 1);
}

async function openedFromInbox(session: AppSession): Promise<void> {
  await session.page.getByTestId("inbox-repo-alpha").click();
  await attributeIs(session, "ready", "data-state", "found", "after the row opened it");
}

async function noticesAre(session: AppSession, expected: unknown[], when: string): Promise<void> {
  let shown: unknown[] = [];
  await waitUntil(
    async () => {
      shown = shownOf(await session.notices());
      return shown.length >= expected.length;
    },
    showMs,
    () => `${when} the recorder held ${JSON.stringify(shown)}`,
  );
  assert.deepEqual(shown, expected, `${when} the recorder held ${JSON.stringify(shown)}`);
}

async function opened(session: AppSession): Promise<void> {
  await select(session, "alpha");
  await attributeIs(session, "header-pull-request", "data-number", "12", "without a click");
  await openCard(session);
  await textHolds(session, "ready-title", "Nothing blocks the merge", "with every row clear");
  await textHolds(session, "ready-row-threads", "Every thread resolved", "once threads are read");
  await session.page.getByTestId("panel-ready").click();
  await gone(session, "ready", "once its panel folded");
  await textHolds(session, "panel-ready-summary", "Nothing blocks the merge", "when folded");
  await session.page.getByTestId("header-pull-request").click();
  await visible(session, "ready-card", "after the header's pull request was pressed");
  await session.page.getByTestId("ready-open").click();
  await textHolds(session, "link-dialog", "pull/12", "after Open on GitHub");
  await session.page.keyboard.press("Escape");
  await textHolds(session, "next-step", "Review changes", "before the file was opened");
  await session.page.getByTestId("next-step").click();
  await textHolds(session, "next-step", "Merge on GitHub", "once every file was opened");
  await session.page.getByTestId("next-step").click();
  await textHolds(session, "link-dialog", "pull/12", "after Merge on GitHub");
  await session.page.keyboard.press("Escape");
  const events = await ghEvents(session);
  const folders = new Set([session.repo, alphaFolder(session)]);
  for (const event of events) {
    const known = event.call !== null && event.call !== undefined;
    const tool = event.args[0] === "--version" || event.args[0] === "auth";
    assert.ok(
      known || tool,
      `gh ran with arguments Satellite never sends, ${event.args.join(" ")}`,
    );
    if (known) assert.ok(folders.has(event.cwd ?? ""), `gh ran in ${event.cwd ?? "no folder"}`);
  }
  assert.deepEqual(session.consoleErrors, [], "the window logged console errors");
}

async function appears(session: AppSession): Promise<void> {
  await select(session, "alpha");
  await showReady(session);
  await textHolds(
    session,
    "pull-request-sentence",
    "No pull request for this branch yet.",
    "without a pull request",
  );
  await startClaude(session, 1);
  await session.mark("opened");
  await endTurn(session, true);
  await attributeIs(session, "header-pull-request", "data-number", "12", "after the turn");
  const asked = (await ghEvents(session)).map((event) => event.args.join(" "));
  assert.ok(
    asked.some((line) => line.startsWith("pr view 12 ")),
    "the stranger's newer pull request was not set aside for the one a writer opened",
  );
  assert.ok(
    !asked.some((line) => line.startsWith("pr view 13 ")),
    "a stranger's pull request was read by number",
  );
}

async function checksFailed(session: AppSession): Promise<void> {
  await inboxReads(session, "Checks failed on the pull request.", "after launch");
  await noticesAre(session, [alphaNotice], "after the checks failed,");
  const notice = shownOf(await session.notices())[0];
  assert.ok(
    notice?.kind === "notice" &&
      !/12|Greet/.test(`${notice.title} ${notice.body}`.replace("alpha", "")),
    "the notice held something the pull request said",
  );
  await startedClaude(session);
  await openedFromInbox(session);
  await attributeIs(session, "ready-row-checks", "data-look", "signal", "with a failed check");
  await session.page.getByTestId("panel-ready").click();
  await gone(session, "ready-card", "once its panel folded");
  await textHolds(session, "next-step", "See what failed", "with a failed check");
  await session.page.getByTestId("next-step").click();
  await visible(session, "ready-card", "after See what failed");
  const toggle = session.page.locator(
    '[data-testid^="pull-request-check-"][data-testid$="-toggle"]',
  );
  await toggle.click();
  const id = (await toggle.getAttribute("data-testid"))?.replace(/-toggle$/, "") ?? "";
  await textHolds(session, `${id}-lines`, "Unexpected var", "in the failing check's log");
  await session.mark("fixed");
  await endTurn(session, true);
  await rowGone(session, "after the checks passed");
  await noticesAre(session, [alphaNotice, closed], "after the checks passed,");
}

async function changesRequested(session: AppSession): Promise<void> {
  await inboxReads(session, "A review asks for changes.", "after launch");
  await startedClaude(session);
  await endTurn(session, true);
  await openedFromInbox(session);
  await attributeIs(session, "ready-row-reviews", "data-look", "signal", "with changes requested");
  await textHolds(session, "ready-row-threads", "2 open threads", "with two open threads");
  await attributeIs(session, "ready-row-threads", "data-blocks", "false", "for open threads");
  await sends(
    session,
    "ready-send-reviews",
    "Review PRR_kwDOverify4001 on pull request #12 asks for changes.",
  );
  await sends(session, "ready-send-threads", "Review threads on pull request #12 are unresolved.");
  await session.mark("answered");
  await endTurn(session, true);
  await rowGone(session, "after the review was answered");
  await attributeIs(session, "ready-row-reviews", "data-look", "clear", "after the approval");
}

async function conflicts(session: AppSession): Promise<void> {
  await inboxReads(session, "The pull request has conflicts.", "after launch");
  await startedClaude(session);
  await endTurn(session, true);
  await openedFromInbox(session);
  await sends(
    session,
    "ready-send-conflicts",
    "Update this branch from main and resolve the conflicts.",
  );
  await session.mark("updated");
  await endTurn(session, false);
  await rowGone(session, "after the branch was updated");
}

async function hostile(session: AppSession): Promise<void> {
  const { page } = session;
  const title = await page.title();
  await startedClaude(session);
  await endTurn(session, true);
  await openCard(session);
  await textHolds(session, "pull-request-check-0", "--repo evil/x", "in the failed checks");
  const written = await page.getByTestId("ready").innerText();
  assert.ok(written.includes("<img src=x"), "a check name's markup was not shown as text");
  assert.ok(!written.includes("\u202e"), "a direction override reached the window unrevealed");
  const counts = await page
    .getByTestId("ready")
    .evaluate((root) =>
      ["img", "script", "iframe", "style", "form", "a[href]"].map(
        (selector) => `${selector} ${String(root.querySelectorAll(selector).length)}`,
      ),
    );
  assert.deepEqual(
    counts,
    ["img 0", "script 0", "iframe 0", "style 0", "form 0", "a[href] 0"],
    "Ready held elements a pull request must never create",
  );
  assert.equal(await page.title(), title, "a pull request changed the document title");
  const typed = await sends(
    session,
    "ready-send-reviews",
    "A review on pull request #12 asks for changes. Read the reviews with gh and address them.",
  );
  assert.ok(!typed.includes("secret"), "a review id carried text into the prompt");
  const events = await ghEvents(session);
  assert.ok(
    events.every((event) => !event.args.join(" ").includes("--repo evil/x")),
    "a check name reached a gh argument",
  );
}

async function signedOut(session: AppSession): Promise<void> {
  await select(session, "alpha");
  await showReady(session);
  await textHolds(
    session,
    "pull-request-sentence",
    "The GitHub CLI is signed out. Run gh auth login in a terminal and come back.",
    "when gh is signed out",
  );
  await stateIs(session, "ready", "unavailable", "when gh is signed out");
}

const parts: Journey[] = [
  { name: "pull-request", scenario: "pr-appears", run: appears },
  { name: "pull-request", scenario: "checks-failed", run: checksFailed },
  { name: "pull-request", scenario: "changes-requested", run: changesRequested },
  { name: "pull-request", scenario: "pr-conflicts", run: conflicts },
  { name: "pull-request", scenario: "hostile-description", run: hostile },
  { name: "pull-request", scenario: "not-signed-in", run: signedOut },
];

export const pullRequestJourney: Journey = {
  name: "pull-request",
  scenario: "pr-open",
  run: opened,
  then: parts,
};
