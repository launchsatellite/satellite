import assert from "node:assert/strict";
import type { AppSession } from "../driver.ts";
import type { Journey } from "../journeys.ts";
import { terminalText } from "../terminal-screen.ts";
import { promptTimeoutMs, visible, waitUntil } from "./conditions.ts";

const windows = process.platform === "win32";
const setMark = windows ? '$mark="kept"' : "export mark=kept";
const printFolder = 'echo "at:$PWD"';
const printMark = 'echo "mark:$mark"';
const runLong = windows ? "ping -n 120 127.0.0.1" : "sleep 120";
const listedTimeoutMs = 60_000;

async function screen({ page }: AppSession): Promise<string> {
  return (await terminalText(page)).replace(/\s/gu, "");
}

async function run({ page }: AppSession, command: string): Promise<void> {
  await page.keyboard.type(command);
  await page.keyboard.press("Enter");
}

async function prompted(session: AppSession, when: string): Promise<void> {
  await waitUntil(
    async () => (await screen(session)) !== "",
    promptTimeoutMs,
    `the shell showed no prompt ${when}`,
  );
}

async function printed(session: AppSession, text: string, problem: string): Promise<void> {
  await waitUntil(async () => (await screen(session)).includes(text), promptTimeoutMs, problem);
}

export const terminalJourney: Journey = {
  name: "terminal",
  scenario: "terminal",
  async run(session) {
    const { page } = session;
    await page.getByTestId("workspace-repo-main").click();
    await page.getByTestId("open-terminal-here").click();
    await visible(session, "terminal", "after Open a terminal");
    await prompted(session, "when it opened");
    await run(session, printFolder);
    const folder = `at:${session.repo}`.replace(/\s/gu, "");
    await printed(session, folder, "the shell never printed the workspace's folder");
    await run(session, setMark);

    await page.getByTestId("session-tab-start").click();
    await visible(session, "start-session", "on the Claude Code tab beside a terminal");
    await page.getByTestId("new-session-menu").click();
    await page.getByTestId("open-terminal").click();
    await visible(session, "terminal", "after Terminal in the menu");
    await run(session, printMark);
    await printed(session, "mark:kept", "Terminal opened another shell");
    assert.equal(await page.getByTestId("session-tab-terminal").count(), 1);

    await run(session, runLong);
    await page.getByTestId("header-processes").click({ timeout: listedTimeoutMs });
    await visible(session, "panel-running-body", "for a command typed at the prompt");
    assert.match(await page.getByTestId("panel-running-body").innerText(), /Terminal/u);
    await page.getByTestId("close-session-terminal").click();
    await visible(session, "close-session-dialog", "with a command running in the terminal");
    assert.equal(
      await page.getByTestId("close-session-sentence").innerText(),
      "Closing stops the terminal and 1 process it started.",
    );
    await page.getByTestId("close-session-cancel").click();

    await page.getByTestId("process-row-0-stop").click();
    await page.getByTestId("header-processes").waitFor({ state: "hidden" });
    await page.locator('[data-testid="terminal"] textarea').focus();
    await run(session, printMark.replace("mark:", "stopped:"));
    await printed(session, "stopped:kept", "Stop on a command ended its shell too");
    await run(session, "exit 3");
    await visible(session, "restart-terminal", "after the shell exited with a code");
    assert.equal(await page.getByTestId("terminal-notice").innerText(), "The terminal ended.");
    await page.getByTestId("restart-terminal").click();
    await prompted(session, "after Open a new terminal");
    assert.equal(await page.getByTestId("restart-terminal").count(), 0);

    await page.getByTestId("new-session-menu").click();
    await page.getByTestId("new-claude").click();
    await visible(session, "session-tab-1", "after Claude Code in the menu");
    await waitUntil(
      () =>
        page.evaluate(
          () => document.activeElement?.closest('[data-testid="terminal"]') instanceof Element,
        ),
      promptTimeoutMs,
      "Claude Code never took the focus after it was chosen in the menu",
    );
  },
};
