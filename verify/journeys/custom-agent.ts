import assert from "node:assert/strict";
import { join } from "node:path";
import type { AppSession } from "../driver.ts";
import type { Journey } from "../journeys.ts";
import { terminalText } from "../terminal-screen.ts";
import {
  bridgeCode,
  gone,
  promptTimeoutMs,
  stateIs,
  terminalFocused,
  visible,
  waitUntil,
} from "./conditions.ts";

const script = join(import.meta.dirname, "..", "stand-ins", "agent.ts");
const command = `"${process.execPath}" "${script}"`;
const newWorkspaceKeys = process.platform === "darwin" ? "Meta+N" : "Control+Shift+N";
const request = 'fix "the login" $(id) & more';
const answered = process.platform !== "win32";

async function starts(session: AppSession): Promise<string[][]> {
  return (await session.standInEvents()).flatMap((event) =>
    event.type === "start" && event.tool !== "gh" ? [[event.tool, ...event.args]] : [],
  );
}

async function started(session: AppSession, count: number, args: string[]): Promise<void> {
  await waitUntil(
    async () => (await starts(session)).length >= count,
    promptTimeoutMs,
    `the agent never started with ${args.join(" ")}`,
  );
  const all = await starts(session);
  assert.equal(all.length, count, "more than one agent started");
  assert.deepEqual(all.at(-1), ["agent", ...args]);
  await waitUntil(
    async () => (await terminalText(session.page)).includes("Agent stand-in"),
    promptTimeoutMs,
    "the agent's own interface never showed",
  );
}

async function says(session: AppSession, word: string, shown: string): Promise<void> {
  await session.page.keyboard.type(word);
  await session.page.keyboard.press("Enter");
  await waitUntil(
    async () => (await terminalText(session.page)).includes(shown),
    promptTimeoutMs,
    `the agent never showed ${shown}`,
  );
}

async function reports(session: AppSession): Promise<void> {
  const { page } = session;
  await terminalFocused(session);
  await says(session, "forge", "Forged");
  await says(session, "query", answered ? "Reports on" : "Reports off");
  await stateIs(session, "session-tab-1", "running", "after reports that must do nothing");
  await says(session, "work", "work");
  await stateIs(session, "session-tab-1", "working", "from the agent's first report");
  await stateIs(session, "workspace-repo-main-status", "working", "on the row");
  await says(session, "ask", "ask");
  await stateIs(session, "session-tab-1", "needs-you", "once the agent asked");
  assert.match(await page.getByTestId("inbox-repo-main").innerText(), /Mine needs you\./u);
  const body = "A custom agent is waiting for you in the main workspace.";
  await waitUntil(
    async () =>
      (await session.notices()).some((line) => line.kind === "notice" && line.body === body),
    promptTimeoutMs,
    "no notification said a custom agent waits",
  );
  const drawn = `${await page.locator("body").innerText()} ${JSON.stringify(await session.notices())}`;
  assert.ok(!/approve it|rm -rf/u.test(drawn), "a report's own words were shown");
  await says(session, "finish", "finish");
  await stateIs(session, "session-tab-1", "done", "once the agent finished");
  assert.equal(await page.getByTestId("inbox-repo-main").count(), 0, "Inbox kept a finished turn");
  await says(session, "clear", "clear");
  await stateIs(session, "session-tab-1", "running", "once the agent cleared its report");
}

async function closeRunning({ page }: AppSession): Promise<void> {
  await page.getByTestId("close-session-1").click();
  assert.match(
    await page.getByTestId("close-session-sentence").innerText(),
    /^Satellite can't see whether Mine is mid-task\./u,
  );
  await page.getByTestId("close-session-confirm").click();
}

export const customAgentJourney: Journey = {
  name: "custom-agent",
  scenario: "codex",
  async run(session) {
    let { page } = session;
    await page.getByTestId("workspace-repo-main").click();
    await page.getByTestId("sidebar-settings").click();
    await page.getByTestId("custom-agent-add").click();
    await page.getByTestId("custom-agent-name").fill("Mine");
    await page.getByTestId("custom-agent-start").fill("./agent chat");
    await page.getByTestId("custom-agent-save").click();
    await visible(session, "custom-agent-said", "for a program inside the workspace");
    await page.getByTestId("custom-agent-start").fill(`${command} chat "two words"`);
    await page.getByTestId("custom-agent-message").fill(`${command} say {message}`);
    await page.getByTestId("custom-agent-resume").fill(`${command} resume`);
    await page.getByTestId("custom-agent-save").click();
    await visible(session, "custom-agent-1", "once the question was accepted");
    const asked = (await session.notices()).flatMap((line) =>
      line.kind === "question" ? [line.message] : [],
    );
    assert.equal(asked.length, 1, "a refused command asked too, or the save asked twice");
    assert.match(asked[0] ?? "", /^Let Satellite run Mine\?/u);
    const question = asked[0] ?? "";
    assert.ok(question.includes(`Start\n${JSON.stringify(process.execPath)}\n`), question);
    assert.ok(question.includes('"chat"  "two words"'), question);
    const unsaved = `custom:${crypto.randomUUID()}`;
    assert.equal(
      await bridgeCode(page, "agents.remove", { id: unsaved, all: true }),
      "invalid-request",
    );
    await page.getByTestId("settings-back").click();

    await page.getByTestId("start-menu").click();
    await page.getByTestId("new-custom-1").click();
    await started(session, 1, ["chat", "two words"]);
    await stateIs(session, "session-tab-1", "running", "before the agent reports");
    assert.equal((await page.getByTestId("session-tab-1").innerText()).trim(), "Mine");
    await reports(session);
    assert.equal((await page.getByTestId("session-tab-1").innerText()).trim(), "Mine");
    await closeRunning(session);
    await visible(session, "start-session", "after the agent closed");
    assert.equal(await page.getByTestId("start-session").innerText(), "Start Mine");
    await session.relaunch();
    ({ page } = session);
    await visible(session, "start-session", "after a restart");
    assert.equal(await page.getByTestId("start-session").innerText(), "Start Mine");
    assert.equal((await starts(session)).length, 1, "a restart started an agent by itself");

    await page.getByTestId("start-menu").click();
    await page.getByTestId("resume-custom-1").click();
    await started(session, 2, ["resume"]);

    await page.keyboard.press(newWorkspaceKeys);
    await page.getByTestId("workspace-request").fill("--yolo now");
    await page.getByTestId("workspace-name").fill("login");
    await waitUntil(
      () => page.getByTestId("create-menu").isEnabled(),
      promptTimeoutMs,
      "New workspace never got ready",
    );
    await page.getByTestId("workspace-name").press("Enter");
    assert.match(
      await page.getByTestId("workspace-request-problem").innerText(),
      /^Start the request with a letter or a number/u,
    );
    assert.ok(await page.getByTestId("create-workspace").isDisabled());
    assert.equal(await page.getByTestId("workspace-steps").count(), 0);
    await page.getByTestId("workspace-request").fill(request);
    await page.getByTestId("create-workspace").click();
    await visible(session, "session-tab-1", "in the new workspace");
    await started(session, 3, ["say", request]);

    await page.getByTestId("sidebar-settings").click();
    await page.getByTestId("custom-agent-1-remove").click();
    await page.getByTestId("custom-agent-1-confirm").click();
    await gone(session, "custom-agent-1", "after it was removed");
    await page.getByTestId("settings-back").click();
    await stateIs(session, "session-tab-1", "running", "once its agent was removed");
    assert.equal(
      await page.getByTestId("new-session").getAttribute("aria-label"),
      "New Claude Code session",
    );
  },
};
