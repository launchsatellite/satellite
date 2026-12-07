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

async function startedTools(session: AppSession, tools: string[], when: string): Promise<void> {
  await waitUntil(
    async () => (await starts(session)).length >= tools.length,
    promptTimeoutMs,
    `no new agent started ${when}`,
  );
  assert.deepEqual(
    (await starts(session)).map(({ tool }) => tool),
    tools,
    `the wrong agent started ${when}`,
  );
}

async function says(session: AppSession, word: string): Promise<void> {
  await session.page.keyboard.type(word);
  await session.page.keyboard.press("Enter");
}

async function withoutCodex(session: AppSession): Promise<void> {
  let { page } = session;
  await page.getByTestId("workspace-repo-alpha").click();
  await page.getByTestId("start-session").click();
  await shows(session, "Claude Code stand-in", "in alpha");
  await terminalFocused(session);
  await says(session, "hello");
  await stateIs(session, "session-tab-1", "working", "after the first prompt");
  await page.getByTestId("workspace-repo-main").click();
  await visible(session, "start-session", "in the main workspace");
  await session.relaunch();
  ({ page } = session);

  await page.getByTestId("workspace-repo-main").click();
  await page.getByTestId("start-menu").click();
  await page.getByTestId("new-codex").click();
  await visible(session, "agent-missing-fix", "with no Codex");
  assert.equal(await page.getByTestId("start-session").innerText(), "Start Claude Code");
  await startedTools(session, ["claude"], "with no Codex");
  await page.getByTestId("workspace-repo-alpha").click();
  await shows(session, "Resumed session", "in alpha with no Codex");
  await startedTools(session, ["claude", "claude"], "once alpha resumed");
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
    await visible(session, "sessions-empty", "with Codex as the last used agent");
    assert.equal(await page.getByTestId("start-session").innerText(), "Start Codex");
    await session.relaunch();
    ({ page } = session);
    await visible(session, "sessions-empty", "after a restart with Codex as the last used agent");
    assert.equal(await page.getByTestId("start-session").innerText(), "Start Codex");
    assert.equal((await starts(session)).length, 1, "a restart started an agent by itself");

    await page.getByTestId("start-session").click();
    await startedTools(session, ["codex", "codex"], "after Start with Codex last used");
    assert.equal(
      await page.getByTestId("new-session").getAttribute("aria-label"),
      "New Codex session",
    );
    await page.getByTestId("new-session").click();
    await startedTools(session, ["codex", "codex", "codex"], "after the plus with Codex last used");
    assert.deepEqual((await starts(session)).at(-1)?.args, own);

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
    await startedTools(
      session,
      ["codex", "codex", "codex", "codex", "claude", "claude"],
      "after the plus with Claude Code last used",
    );
  },
  then: [{ name: "codex", scenario: "inbox", run: withoutCodex }],
};
