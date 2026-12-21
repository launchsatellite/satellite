import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AppSession } from "../driver.ts";
import type { Journey } from "../journeys.ts";
import {
  openRail,
  promptTimeoutMs,
  standInInput,
  startClaude,
  stateIs,
  visible,
  waitUntil,
} from "./conditions.ts";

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

async function sendsNotesToTheLead(session: AppSession): Promise<void> {
  const { page } = session;
  const src = join(session.repo, ".claude", "worktrees", "auth", "src");
  await mkdir(src, { recursive: true });
  await writeFile(join(src, "login.ts"), "export const login = true;\n");
  await openRail(session);
  await visible(session, "changes-file-0", "after the worktree changed");
  await page.getByTestId("changes-file-0").click();
  await visible(session, "diff", "after opening the changed file");
  await page.keyboard.press("n");
  await page.getByTestId("note-add").click();
  await visible(session, "note-box", "after Add note");
  await page.keyboard.type("Is this the login you meant?");
  await page.keyboard.press(process.platform === "darwin" ? "Meta+Enter" : "Control+Enter");
  const add = page.getByTestId("notes-add");
  await visible(session, "notes-add", "once a note is kept");
  const label = await add.innerText();
  assert.match(label, /Auth cleanup in main/u, `the button read "${label}" without the lead`);
  const before = (await session.standInEvents()).length;
  await add.click();
  let typed = "";
  await waitUntil(
    async () => {
      typed = await standInInput(session, before);
      return typed.includes("Is this the login you meant?") && typed.endsWith("\u001b[201~");
    },
    promptTimeoutMs,
    () => `the lead's prompt never got the notes, it read ${JSON.stringify(typed)}`,
  );
  assert.match(typed, /in the worktree at .*worktrees[\\/]auth, branch auth\. /u);
  assert.ok(
    typed.startsWith("\u001b[200~") && typed.split("\u001b[200~").length === 2,
    `the notes were not one bracketed paste: ${JSON.stringify(typed)}`,
  );
  await waitUntil(
    async () =>
      (await page.getByTestId("workspace-repo-main").getAttribute("aria-current")) === "true",
    promptTimeoutMs,
    "adding the notes did not open the lead's workspace",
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
    assert.match(step, /src[\\/]login\.ts/u, `the last step read "${step}" without its file`);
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
    await sendsNotesToTheLead(session);
    assert.deepEqual(session.consoleErrors, [], "the window logged console errors");
  },
};
