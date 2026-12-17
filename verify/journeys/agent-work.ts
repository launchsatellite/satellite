import assert from "node:assert/strict";
import type { AppSession } from "../driver.ts";
import type { Journey } from "../journeys.ts";
import { promptTimeoutMs, startClaude, stateIs, visible, waitUntil } from "./conditions.ts";

async function readsAs(session: AppSession, expected: string, when: string): Promise<void> {
  const sentence = session.page.getByTestId("sessions-empty");
  let read = "";
  await waitUntil(
    async () => {
      read = (await sentence.count()) === 0 ? "" : await sentence.innerText();
      return read.includes(expected);
    },
    promptTimeoutMs,
    () => `the worktree's page read "${read}" instead of "${expected}" ${when}`,
  );
}

export const agentWorkJourney: Journey = {
  name: "agent-work",
  scenario: "agent-work",
  async run(session) {
    const { page } = session;
    await visible(session, "workspace-repo-main", "at launch");
    await page.getByTestId("workspace-repo-main").click();
    await startClaude(session, 1);
    await page.keyboard.press("Enter");
    await stateIs(
      session,
      "workspace-repo-auth-status",
      "working",
      "while the subagent edits there",
    );

    await page.getByTestId("workspace-repo-auth").click();
    await readsAs(session, "An agent from Auth cleanup is working here.", "while it works");
    const step = await page.getByTestId("lead-step").innerText();
    assert.ok(step.includes("src/login.ts"), `the last step read "${step}" without its file`);
    await session.screenshot("agent-work-working");

    await page.getByTestId("go-to-lead").click();
    await waitUntil(
      async () =>
        (await page.getByTestId("workspace-repo-main").getAttribute("aria-current")) === "true",
      promptTimeoutMs,
      "Go to main did not open main",
    );
    await visible(session, "terminal", "after Go to main");

    await session.mark("subagent-done");
    await stateIs(session, "workspace-repo-auth-status", "idle", "after the subagent stopped");
    await page.getByTestId("workspace-repo-auth").click();
    await readsAs(session, "The agent from Auth cleanup finished here", "after it stopped");
    assert.deepEqual(session.consoleErrors, [], "the window logged console errors");
  },
};
