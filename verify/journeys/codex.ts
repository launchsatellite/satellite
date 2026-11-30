import assert from "node:assert/strict";
import type { AppSession } from "../driver.ts";
import type { Journey } from "../journeys.ts";
import { terminalText } from "../terminal-screen.ts";
import { promptTimeoutMs, stateIs, terminalFocused, visible, waitUntil } from "./conditions.ts";

const own = ["--no-daemon", "-c", 'tui.terminal_title=["thread-name"]'];
const request = "resume the login";

async function starts(session: AppSession) {
  return (await session.standInEvents()).flatMap((event) =>
    event.type === "start" && event.tool !== "gh" ? [event] : [],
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

export const codexJourney: Journey = {
  name: "codex",
  scenario: "codex",
  async run(session) {
    let { page } = session;
    await page.getByTestId("workspace-repo-main").click();
    await visible(session, "start-session", "in the main workspace");
    assert.equal(await page.getByTestId("start-session").innerText(), "Start Claude Code");
    await page.getByTestId("start-menu").click();
    await page.getByTestId("resume-codex").click();
    await shows(session, "Pick a session", "after Resume a Codex session");
    await terminalFocused(session);
    assert.deepEqual((await starts(session)).at(-1)?.args, [...own, "resume"]);

    await page.keyboard.press("Control+C");
    await visible(session, "start-session", "after Codex ended");
    assert.equal(await page.getByTestId("terminal-notice").innerText(), "Codex ended.");
    await page.getByTestId("close-session-1").click();
    await visible(session, "codex-note", "with Codex as the last used agent");
    assert.equal(await page.getByTestId("start-session").innerText(), "Start Codex");
    await session.relaunch();
    ({ page } = session);
    await visible(session, "codex-note", "after a restart with Codex as the last used agent");
    assert.equal((await starts(session)).length, 1, "a restart started an agent by itself");

    await page.keyboard.press(process.platform === "darwin" ? "Meta+N" : "Control+Shift+N");
    await page.getByTestId("workspace-request").fill(request);
    await page.getByTestId("workspace-name").fill("login");
    await page.getByTestId("create-workspace").click();
    await shows(session, `> ${request}`, "in the new workspace");
    const started = (await starts(session)).at(-1);
    assert.equal(started?.tool, "codex", "the new workspace started another agent");
    assert.deepEqual(started.args, [...own, "--", request]);
    await waitUntil(
      async () => (await page.getByTestId("session-tab-1").innerText()).includes(request),
      promptTimeoutMs,
      "the tab never took Codex's name for its session",
    );
    await stateIs(session, "session-tab-1", "working", "from Codex's first report");
    await terminalFocused(session);
    await says(session, "ask");
    await stateIs(session, "session-tab-1", "needs-you", "once Codex asked");
    assert.match(await page.getByTestId("inbox-repo-login").innerText(), /Codex needs you\./u);
    await says(session, "finish");
    await stateIs(session, "session-tab-1", "done", "once Codex finished");
    await says(session, "work");
    await stateIs(session, "session-tab-1", "working", "once Codex worked again");
    await page.getByTestId("close-session-1").click();
    await visible(session, "close-session-dialog", "with Codex mid-task");
    assert.match(
      await page.getByTestId("close-session-sentence").innerText(),
      /^Codex is mid-task\./u,
    );
    await page.getByTestId("close-session-cancel").click();

    await page.getByTestId("new-session-menu").click();
    await page.getByTestId("new-claude").click();
    await shows(session, "Claude Code stand-in", "after Claude Code in the menu");
    await terminalFocused(session);
    await page.getByTestId("new-session").click();
    await visible(session, "session-tab-3", "after the plus");
    await waitUntil(
      async () => (await starts(session)).length === 4,
      promptTimeoutMs,
      "the plus never started a session",
    );
    assert.deepEqual(
      (await starts(session)).map(({ tool }) => tool),
      ["codex", "codex", "claude", "claude"],
      "the plus didn't start the last used agent",
    );
  },
};
