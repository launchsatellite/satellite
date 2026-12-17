import assert from "node:assert/strict";
import { stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Journey } from "../journeys.ts";
import {
  inboxCountIs,
  openRail,
  promptTimeoutMs,
  startClaude,
  visible,
  waitUntil,
} from "./conditions.ts";

const deckKeys = process.platform === "darwin" ? "Meta+0" : "Control+Shift+0";

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

export const deckJourney: Journey = {
  name: "deck",
  scenario: "deck",
  async run(session) {
    const { page } = session;
    const plate = page.getByTestId("deck-plate");
    const line = page.getByTestId("deck-line");
    const folder = join(session.home, "deck");
    await visible(session, "deck-plate", "at launch");
    assert.equal(await line.innerText(), "Ask anything, try an idea");
    assert.equal(await exists(folder), false, "the Deck's folder was made before it opened");

    await plate.focus();
    await page.keyboard.press("Enter");
    await visible(session, "deck-header", "after Enter on the plate");
    assert.match(await page.getByTestId("sessions-empty").innerText(), /Your room in Satellite/);
    assert.equal(await exists(folder), true, "opening the Deck made no folder");
    assert.equal(await plate.getAttribute("aria-current"), "page");

    await startClaude(session, 1);
    await page.keyboard.press("Enter");
    await waitUntil(
      async () => (await line.innerText()) === "Plan the week",
      promptTimeoutMs,
      "the plate never named the working session",
    );
    assert.equal(await page.getByTestId("deck-count").innerText(), "1");
    await page.keyboard.press("Enter");
    await waitUntil(
      async () => (await plate.getAttribute("data-needs")) === "true",
      promptTimeoutMs,
      "the plate never showed that the session needs you",
    );
    assert.equal(await line.innerText(), "Plan the week needs you");
    await inboxCountIs(session, "1", "with the Deck's session asking");

    await writeFile(join(folder, "note.md"), "# A note\n");
    await openRail(session);
    await page.getByTestId("files-row-0").click({ timeout: promptTimeoutMs });
    assert.equal(await page.getByTestId("file-tab-0").innerText(), "note.md");

    await page.getByTestId("workspace-repo-main").click();
    await visible(session, "workspace-header", "after leaving the Deck");
    await page.keyboard.press(deckKeys);
    await visible(session, "deck-header", "after Go to the Deck");
  },
};
