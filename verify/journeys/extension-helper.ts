import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { FrameLocator } from "playwright-core";
import { z } from "zod";
import type { AppSession } from "../driver.ts";
import type { Journey } from "../journeys.ts";
import { bridgeAnswer, openRail, processGone, visible, waitUntil } from "./conditions.ts";

const waitMs = 15_000;
const id = "verify.helper";
const tab = "rail-tab-verify_helper__echo";
const installed = z.object({
  extensions: z.array(z.object({ source: z.object({ path: z.string() }) })),
});
const listed = z.object({
  ok: z.literal(true),
  value: z.object({ extensions: z.array(z.object({ id: z.string(), on: z.boolean() })) }),
});
const pids = z.tuple([z.number(), z.number()]);

async function questions(session: AppSession): Promise<string[]> {
  return (await session.notices()).flatMap((line) =>
    line.kind === "question" ? [line.message] : [],
  );
}

async function turnOn(session: AppSession, asked: number): Promise<void> {
  await bridgeAnswer(session.page, "extensions.set-on", { id, on: true });
  const shown = await questions(session);
  assert.equal(
    shown.length,
    asked,
    `Satellite asked ${String(shown.length)} times, not ${String(asked)}`,
  );
  const question = shown.at(-1) ?? "";
  assert.match(question, /^Turn on Echo\?\n1\.0\.0 from /, "the question named no extension");
  assert.match(question, /"node"\n"echo\.mjs"/, "the question didn't quote the command");
}

async function isOn(session: AppSession): Promise<boolean> {
  const { value } = listed.parse(await bridgeAnswer(session.page, "extensions.list", {}));
  return value.extensions.some((extension) => extension.id === id && extension.on);
}

async function helperPids(session: AppSession): Promise<[number, number] | undefined> {
  const file = join(session.home, "extensions", id, "data", "pids.json");
  const text = await readFile(file, "utf8").catch(() => undefined);
  try {
    const parsed = text === undefined ? undefined : pids.safeParse(JSON.parse(text));
    return parsed?.success === true ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

async function restarted(session: AppSession, before: number, when: string): Promise<number> {
  let now: number | undefined;
  await waitUntil(
    async () => {
      now = (await helperPids(session))?.[0];
      return now !== undefined && now !== before;
    },
    waitMs,
    `the helper never started again ${when}`,
  );
  return now ?? 0;
}

async function lineCount(frame: FrameLocator, key: string): Promise<number> {
  return frame.locator(`[data-line="${key}"]`).count();
}

async function echoes(frame: FrameLocator, when: string): Promise<void> {
  const before = await lineCount(frame, "message");
  await frame.locator("#send").click();
  await waitUntil(
    async () => (await lineCount(frame, "message")) > before,
    waitMs,
    `the helper never answered ${when}`,
  );
  assert.equal(
    (await frame.locator('[data-line="message"]').last().innerText()).trim(),
    'message {"echo":"hello","project":"repo"}',
    `the helper answered something else ${when}`,
  );
}

export const extensionHelperJourney: Journey = {
  name: "extension-helper",
  scenario: "extension-helper",
  async run(session) {
    const { page } = session;
    await page.getByTestId("workspace-repo-main").click();
    await openRail(session);
    assert.equal(await isOn(session), false, "a helper ran before anyone approved it");
    await turnOn(session, 1);
    await page.getByTestId(tab).click();
    const frame = page.frameLocator('[data-testid="rail-view-frame"]');
    await waitUntil(
      async () => (await lineCount(frame, "helper")) === 1,
      waitMs,
      "the view never saw its helper",
    );
    await echoes(frame, "after it was turned on");
    let helper = (await helperPids(session))?.[0] ?? 0;
    for (const round of [1, 2, 3]) {
      await frame.locator("#crash").click();
      helper = await restarted(session, helper, `after crash ${String(round)}`);
    }
    await frame.locator("#crash").click();
    await waitUntil(
      async () => (await lineCount(frame, "exit")) === 1,
      waitMs,
      "the view never heard its helper stopped after a fourth crash in a minute",
    );
    await frame.locator("#restart").click();
    await restarted(session, helper, "after Restart");
    await echoes(frame, "after Restart");
    const [last = 0, child = 0] = (await helperPids(session)) ?? [];
    await page.getByTestId("rail-tab-workspace").click();
    await waitUntil(
      () => processGone(last) && processGone(child),
      waitMs,
      "the helper or its child kept running after its last view was hidden",
    );
    const { extensions } = installed.parse(
      JSON.parse(await readFile(join(session.home, "extensions.json"), "utf8")),
    );
    const folder = extensions[0]?.source.path ?? "";
    const manifest = join(folder, "satellite-extension.json");
    await writeFile(
      manifest,
      (await readFile(manifest, "utf8")).replace('["echo.mjs"]', '["echo.mjs", "--changed"]'),
    );
    await bridgeAnswer(page, "extensions.reload", { id });
    assert.equal(await isOn(session), false, "a changed command kept running without a question");
    await turnOn(session, 2);
    assert.equal(await isOn(session), true, "the extension stayed off after Turn on");
    await visible(session, tab, "once turned on again");
    if (process.platform === "win32") return;
    await page.getByTestId(tab).click();
    await restarted(session, last, "with the changed command");
    const [quitting = 0, quittingChild = 0] = (await helperPids(session)) ?? [];
    await session.quit();
    assert.ok(
      processGone(quitting) && processGone(quittingChild),
      "the helper or its child kept running after Satellite quit",
    );
  },
};
