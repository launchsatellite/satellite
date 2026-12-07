import assert from "node:assert/strict";
import type { AppSession } from "../driver.ts";
import type { Journey } from "../journeys.ts";
import { terminalText } from "../terminal-screen.ts";
import { promptTimeoutMs, stateIs, terminalFocused, visible, waitUntil } from "./conditions.ts";

const own = ["--no-leader"];
const request = "login fix";
const reports = process.platform !== "win32";

async function starts(session: AppSession) {
  return (await session.standInEvents()).flatMap((event) =>
    event.type === "start" && event.tool === "grok" ? [event] : [],
  );
}

async function shows(session: AppSession, text: string, when: string): Promise<void> {
  await waitUntil(
    async () => (await terminalText(session.page)).includes(text),
    promptTimeoutMs,
    `the terminal never showed ${text} ${when}`,
  );
}

async function says(session: AppSession, word: string): Promise<void> {
  await session.page.keyboard.type(word);
  await session.page.keyboard.press("Enter");
}

async function withoutGrok(session: AppSession): Promise<void> {
  const { page } = session;
  await page.getByTestId("workspace-repo-main").click();
  await page.getByTestId("start-menu").click();
  await page.getByTestId("new-grok").click();
  await visible(session, "agent-missing-fix", "with no Grok Build");
  assert.match(
    await page.getByTestId("agent-missing-fix").innerText(),
    /x\.ai\/cli\/unified\/install/u,
  );
  assert.equal(await page.getByTestId("start-session").innerText(), "Start Claude Code");
}

export const grokJourney: Journey = {
  name: "grok",
  scenario: "grok",
  async run(session) {
    const { page } = session;
    await page.getByTestId("workspace-repo-main").click();
    await visible(session, "start-session", "in the main workspace");
    await page.getByTestId("start-menu").click();
    await visible(session, "new-grok", "in the agent menu");
    assert.equal(await page.getByTestId("resume-grok").count(), 0, "Grok Build offered a resume");
    await page.getByTestId("new-grok").click();
    await shows(
      session,
      reports ? "Reports on" : "Reports off",
      "once Grok Build asked whether Satellite reads reports",
    );
    assert.deepEqual((await starts(session)).at(-1)?.args, own);
    await terminalFocused(session);
    await says(session, "work");
    if (reports) await stateIs(session, "session-tab-1", "working", "from Grok Build's report");
    const tab = await page.getByTestId("session-tab-1").innerText();
    assert.ok(
      tab.includes("Grok Build") && !tab.includes("Working"),
      `the tab took Grok Build's changing title as its name, it read ${tab}`,
    );
    await page.keyboard.press("Control+C");
    await visible(session, "start-session", "after Grok Build ended");
    assert.equal(await page.getByTestId("start-session").innerText(), "Start Grok Build");

    await page.keyboard.press(process.platform === "darwin" ? "Meta+N" : "Control+Shift+N");
    await page.getByTestId("workspace-request").fill(request);
    await page.getByTestId("workspace-name").fill("login");
    await page.getByTestId("create-workspace").click();
    await shows(session, `> ${request}`, "in the new workspace");
    assert.deepEqual((await starts(session)).at(-1)?.args, [...own, "--", request]);
    if (!reports) {
      await page.getByTestId("close-session-1").click();
      await visible(session, "close-session-dialog", "with Grok Build's status unseen");
      await page.getByTestId("close-session-cancel").click();
      return;
    }
    await stateIs(session, "session-tab-1", "working", "from Grok Build's first report");
    await terminalFocused(session);
    await says(session, "ask");
    await stateIs(session, "session-tab-1", "needs-you", "once Grok Build asked");
    assert.match(await page.getByTestId("inbox-repo-login").innerText(), /Grok Build needs you\./u);
    await says(session, "finish");
    await stateIs(session, "session-tab-1", "done", "once Grok Build finished");
    await says(session, "work");
    await stateIs(session, "session-tab-1", "working", "once Grok Build worked again");
    await page.getByTestId("close-session-1").click();
    await visible(session, "close-session-dialog", "with Grok Build mid-task");
    assert.match(
      await page.getByTestId("close-session-sentence").innerText(),
      /^Grok Build is mid-task\./u,
    );
    await page.getByTestId("close-session-cancel").click();
  },
  then: [{ name: "grok", scenario: "inbox", run: withoutGrok }],
};
