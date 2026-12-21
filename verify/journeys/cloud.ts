import assert from "node:assert/strict";
import type { AppSession } from "../driver.ts";
import type { Journey } from "../journeys.ts";
import { promptTimeoutMs, visible, waitUntil } from "./conditions.ts";

async function chipReads(session: AppSession, state: RegExp, when: string): Promise<void> {
  const chip = session.page.getByTestId("cloud-chip");
  let read = "";
  await waitUntil(
    async () => {
      read = (await chip.count()) === 0 ? "" : await chip.innerText();
      return state.test(read);
    },
    promptTimeoutMs,
    () => `${when} the copy read "${read}"`,
  );
}

export const cloudJourney: Journey = {
  name: "cloud",
  scenario: "cloud-settings",
  builtOnly:
    "a packaged app proves its web app's login on the real address, so CI, which runs only packaged journeys, never runs this one",
  async run(session) {
    const { page } = session;
    await visible(session, "deck-plate", "at launch");
    const ranVercel = async () =>
      (await session.standInEvents()).some((event) => "tool" in event && event.tool === "vercel");
    assert.equal(await ranVercel(), false, "Vercel's command ran before Settings, Cloud opened");
    await page.getByTestId("sidebar-settings").click();
    await page.getByTestId("cloud-connect").click({ timeout: promptTimeoutMs });
    await visible(session, "cloud-code", "after Connect");
    await session.mark("vercel-confirmed");
    await visible(session, "cloud-connected", "after the sign-in was confirmed");

    await page.getByTestId("cloud-base-set-up").click({ timeout: promptTimeoutMs });
    await visible(session, "cloud-base-open", "after setting up the base sandbox");
    await page.getByTestId("cloud-deploy").click({ timeout: promptTimeoutMs });
    await visible(session, "cloud-web-ready", "after deploying the web app");
    await page.keyboard.press("Escape");

    await page.getByTestId("deck-plate").click({ timeout: promptTimeoutMs });
    await page.getByTestId("deck-menu").click({ timeout: promptTimeoutMs });
    await page.getByTestId("deck-add-cloud").click({ timeout: promptTimeoutMs });
    await chipReads(session, /\bON\b/, "after Add a cloud copy");

    await page.getByTestId("cloud-panel-stop").click({ timeout: promptTimeoutMs });
    await chipReads(session, /ASLEEP/, "after Stop");
    await session.relaunch();
    await chipReads(session, /ASLEEP/, "after a relaunch, with Vercel connected before");
  },
};
