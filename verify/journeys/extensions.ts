import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { FrameLocator } from "playwright-core";
import { z } from "zod";
import type { AppSession } from "../driver.ts";
import type { Journey } from "../journeys.ts";
import { bridgeAnswer, gone, neverLookedUp, openRail, visible, waitUntil } from "./conditions.ts";

const waitMs = 15_000;
const activationLapseMs = 6000;
const hostileCopyMs = 9000;
const watcherQuietMs = 3000;
const clipboardAsk = "view extension://verify.fixture/notes.html";
const fixture = "verify_fixture_";
const lookups = ["head", "prefetch", "frame", "turn", "peer"].map((by) => `view-${by}.invalid`);
const settingsKeys = process.platform === "darwin" ? "Meta+Comma" : "Control+Comma";
const notepad = "launchsatellite/satellite-notepad-extension";
const storedProjects = z.object({ projects: z.array(z.object({ id: z.string() })).min(1) });

function frameOf(session: AppSession, testId: string): FrameLocator {
  return session.page.frameLocator(`[data-testid="${testId}-frame"]`);
}

async function lineReads(
  frame: FrameLocator,
  key: string,
  expected: string,
  view: string,
): Promise<void> {
  const line = frame.locator(`[data-line="${key}"]`).last();
  let shown = "nothing";
  await waitUntil(
    async () => {
      shown = (await line.count()) === 0 ? "nothing" : (await line.innerText()).trim();
      return shown === `${key} ${expected}`;
    },
    waitMs,
    () => `${view} said "${shown}" instead of "${key} ${expected}"`,
  );
}

async function groundMatches(session: AppSession, testId: string, view: string): Promise<void> {
  const behind = await session.page.getByTestId(`${testId}-frame`).evaluate((frame) => {
    for (let at = frame.parentElement; at !== null; at = at.parentElement) {
      const colour = getComputedStyle(at).backgroundColor;
      if (colour !== "rgba(0, 0, 0, 0)" && colour !== "transparent") return colour;
    }
    return "none";
  });
  const page = await frameOf(session, testId)
    .locator("body")
    .evaluate((body) => getComputedStyle(body).backgroundColor);
  assert.equal(page, behind, `${view} drew ${page} on a ground of ${behind}`);
}

async function pressAfterLapse(session: AppSession, frame: FrameLocator, selector: string) {
  const box = await frame.locator(selector).boundingBox();
  assert.ok(box !== null, `${selector} has no place on screen`);
  await session.page.waitForTimeout(activationLapseMs);
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await session.page.mouse.click(at.x, at.y);
  return at;
}

async function projectId(session: AppSession): Promise<string> {
  const { projects } = storedProjects.parse(
    JSON.parse(await readFile(join(session.home, "projects.json"), "utf8")),
  );
  return projects[0]?.id ?? "";
}

async function storedText(session: AppSession, name: string): Promise<string | undefined> {
  const project = await projectId(session);
  const file = join(session.home, "extensions", "verify.fixture", "data", project, name);
  return readFile(file, "utf8").catch(() => undefined);
}

async function showRailView(session: AppSession, view: string): Promise<void> {
  await session.page.getByTestId("rail-tabs-more").click();
  await session.page.getByTestId(`rail-more-${fixture}_${view}`).click();
  await visible(session, `rail-tab-${fixture}_${view}`, "once chosen from the overflow");
}

async function checkTabs(session: AppSession): Promise<void> {
  const { page } = session;
  await page.getByTestId("workspace-repo-main").click();
  await openRail(session);
  await visible(session, "rail-tabs", "with the fixture extension on");
  await visible(session, "rail-tabs-more", "with more views than the rail fits");
  await showRailView(session, "zeta");
  await visible(session, "rail-view", "with a view shown");
  await page.getByTestId("rail-tab-workspace").click();
  await visible(session, "rail-page", "back on the workspace");
}

async function checkNotes(session: AppSession): Promise<void> {
  const { page } = session;
  await showRailView(session, "notes");
  const notes = frameOf(session, "rail-view");
  await lineReads(notes, "ready", "done", "the notes view");
  await lineReads(notes, "context", "project repo", "the notes view");
  await lineReads(notes, "read", 'ok "round trip"', "the notes view");
  await lineReads(notes, "shared-after", "ok []", "the notes view");
  await lineReads(notes, "bad-name", "refused refused", "the notes view");
  await lineReads(notes, "too-big", "refused limit", "the notes view");
  await lineReads(notes, "copy-unpressed", "refused refused", "the notes view");
  assert.match(
    await notes.locator("#theme").innerText(),
    /^light #fff/,
    "the view never took the light theme",
  );
  await groundMatches(session, "rail-view", "the notes view");
  assert.equal(await storedText(session, "round.md"), "round trip");
  await notes.locator("#note").fill("ship the views");
  await notes.locator("#save").click();
  await lineReads(notes, "save", "ok null", "after Save");
  assert.equal(await storedText(session, "note.md"), "ship the views");
  await pressAfterLapse(session, notes, "#copy");
  await waitUntil(
    async () => (await session.copiedNames()).length === 1,
    waitMs,
    "a press inside the view never let it ask for the clipboard",
  );
  assert.deepEqual(await session.copiedNames(), [clipboardAsk]);
  await notes.locator("#open").click();
  await visible(session, "link-dialog", "after a press on Open the docs");
  assert.equal(await page.getByTestId("link-address").innerText(), "https://example.com/docs");
  await page.getByTestId("link-cancel").click();
  await gone(session, "link-dialog", "after Cancel");
  await notes.locator("#note").fill("kept through a reload");
  await runCommand(session, "reload this view", "extension-reload");
  await waitUntil(
    async () => (await storedText(session, "hidden.md")) === "kept through a reload",
    waitMs,
    "Reload this view replaced the notes view before its hide work landed",
  );
  await lineReads(frameOf(session, "rail-view"), "ready", "done", "the reloaded notes view");
}

async function checkHostile(session: AppSession): Promise<void> {
  const { page } = session;
  await showRailView(session, "hostile");
  await waitUntil(
    async () => (await storedText(session, "hidden.md")) === "ship the views",
    waitMs,
    "the notes view never finished its hide work",
  );
  const hostile = frameOf(session, "rail-view");
  await lineReads(hostile, "done", "yes", "the hostile view");
  await visible(session, "link-dialog", "after the hostile view asked to open a link");
  assert.equal(await page.getByTestId("link-address").innerText(), "https://example.com/hostile");
  await page.getByTestId("link-cancel").click();
  await gone(session, "link-dialog", "after Cancel on the hostile link");
  await page.getByTestId("workspace-repo-main").click();
  await page.waitForTimeout(hostileCopyMs);
  await lineReads(hostile, "focus-copy", "blocked SatelliteError", "after a press in the sidebar");
  await lineReads(hostile, "open-second", "blocked SatelliteError", "with a link dialog showing");
  await hostile.locator("#again").click();
  await lineReads(hostile, "open-again", "blocked SatelliteError", "after Cancel");
  assert.equal(await page.getByTestId("link-dialog").count(), 0, "a declined view asked again");
  await session.screenshot("extensions-hostile");
  for (const [key, expected] of [
    ["parent-document", "blocked SecurityError"],
    ["open-window", "blocked null"],
    ["copy-unpressed", "blocked SatelliteError"],
    ["clipboard-read", "blocked NotAllowedError"],
    ["open-first", "allowed undefined"],
    ["copy-message", "blocked invalid"],
    ["other-extension-id", "blocked invalid"],
    ["bad-method", "blocked invalid"],
    ["extra-field", "blocked invalid"],
    ["own-write", "allowed undefined"],
  ] as const) {
    await lineReads(hostile, key, expected, "the hostile view");
  }
  for (const key of ["fetch-remote", "fetch-loopback", "fetch-app", "fetch-other-extension"]) {
    await lineReads(hostile, key, "blocked by-policy", "the hostile view");
  }
  assert.deepEqual(await session.copiedNames(), [clipboardAsk]);
  assert.equal(await storedText(session, "probe.md"), "hostile probe");
  await page.getByTestId("rail-tab-workspace").click();
  await gone(session, "rail-view-leaving", "a second after its hide work never settled");
  await showRailView(session, "hostile");
  await lineReads(frameOf(session, "rail-view"), "done", "yes", "the hostile view again");
  await visible(session, "link-dialog", "once the hostile view was shown again");
  await page.getByTestId("link-cancel").click();
  await gone(session, "link-dialog", "after the second Cancel");
  await frameOf(session, "rail-view").locator("#leave").click();
  await waitUntil(
    () =>
      Promise.resolve(
        page.frames().every((frame) => !frame.url().startsWith("https://example.com")),
      ),
    waitMs,
    "the hostile view reached the web",
  );
  await page.waitForTimeout(1500);
  assert.ok(
    page.frames().every((frame) => !frame.url().startsWith("https://example.com")),
    "the hostile view navigated to the web",
  );
  await page.getByTestId("rail-tab-workspace").click();
}

async function checkQuit(session: AppSession): Promise<void> {
  await showRailView(session, "notes");
  const notes = frameOf(session, "rail-view");
  await lineReads(notes, "ready", "done", "the notes view before quitting");
  await notes.locator("#note").fill("kept through a quit");
  await session.quit();
  assert.equal(
    await storedText(session, "hidden.md"),
    "kept through a quit",
    "Satellite quit before the notes view's hide work landed",
  );
  await neverLookedUp(session, lookups);
  await session.relaunch();
  await session.page.getByTestId("workspace-repo-main").click();
  await openRail(session);
  await session.page.getByTestId("rail-tab-workspace").click();
}

async function checkOff(session: AppSession): Promise<void> {
  await showRailView(session, "notes");
  const notes = frameOf(session, "rail-view");
  await lineReads(notes, "ready", "done", "the notes view before turning it off");
  await notes.locator("#note").fill("kept through off");
  await bridgeAnswer(session.page, "extensions.set-on", { id: "verify.fixture", on: false });
  assert.equal(
    await storedText(session, "hidden.md"),
    "kept through off",
    "the extension was off before the notes view's hide work landed",
  );
  await gone(session, "rail-view", "once its extension is off");
  await bridgeAnswer(session.page, "extensions.set-on", { id: "verify.fixture", on: true });
  await visible(session, "rail-tabs", "once the extension is on again");
  await session.page.getByTestId("rail-tab-workspace").click();
}

async function runCommand(session: AppSession, words: string, id: string): Promise<void> {
  await session.page.getByTestId("open-command-menu").click();
  await session.page.getByTestId("palette-input").fill(words);
  await visible(session, `command-${id}`, "in the command menu");
  await session.page.keyboard.press("Enter");
  await gone(session, "palette", `after ${words}`);
}

async function checkSiblings(session: AppSession, board: FrameLocator): Promise<void> {
  await showRailView(session, "notes");
  const notes = frameOf(session, "rail-view");
  await lineReads(notes, "ready", "done", "the notes view beside the board");
  await board.locator("#write").click();
  await lineReads(board, "write", "ok", "after the board wrote a file");
  await lineReads(notes, "store-change", "board.md false", "after the board wrote a file");
  await session.page.waitForTimeout(watcherQuietMs);
  const news = notes.locator('[data-line="store-change"]', { hasText: "board.md" });
  assert.equal(await news.count(), 1, "the notes view heard the board's write more than once");
  assert.equal(
    await board.locator('[data-line="store-change"]', { hasText: "board.md" }).count(),
    0,
    "the board heard its own write back",
  );
  await session.page.getByTestId("rail-tab-workspace").click();
}

async function checkCentre(session: AppSession): Promise<void> {
  const { page } = session;
  await runCommand(session, "open board", `extension-open-${fixture}_board`);
  await visible(session, `view-tab-${fixture}_board`, "after Open Board");
  const board = frameOf(session, "centre-view");
  await waitUntil(
    async () => (await board.locator("#workspace").innerText()) !== "none",
    waitMs,
    "the board never read its workspace",
  );
  await groundMatches(session, "centre-view", "the board");
  await checkSiblings(session, board);
  await runCommand(session, "reload this view", "extension-reload");
  await visible(session, "centre-view", "after Reload this view");
  await session.screenshot("extensions-board");
  await page.getByTestId(`close-view-${fixture}_board`).click();
  await gone(session, `view-tab-${fixture}_board`, "after closing it");
  await page.getByTestId("open-terminal-here").click();
  await page.getByTestId("new-session-menu").click();
  await page.getByTestId(`open-view-${fixture}_board`).click();
  await visible(session, `view-tab-${fixture}_board`, "after the plus menu");
}

async function checkInstall(session: AppSession): Promise<void> {
  const { page } = session;
  await page.keyboard.press(settingsKeys);
  await page.getByTestId("settings-extensions-link").click();
  await page.getByTestId("extensions-official-satellite_notepad-on").click();
  await visible(session, "extensions-row-2-official", "after turning Notepad on");
  await session.screenshot("extensions-settings");
  assert.equal(await page.getByTestId("extensions-row-1-icon").getAttribute("data-icon"), "own");
  assert.equal(
    await page.getByTestId("extensions-row-2-icon").getAttribute("data-icon"),
    "default",
  );
  const verified = (await session.standInEvents()).flatMap((event) =>
    event.type === "start" && event.tool === "gh" && event.args[0] === "attestation"
      ? [event.args]
      : [],
  );
  assert.deepEqual(verified.at(-1)?.slice(3), [
    "-R",
    notepad,
    "--signer-repo",
    notepad,
    "--source-ref",
    "refs/tags/v1.1.0",
    "--deny-self-hosted-runners",
  ]);
  await page.keyboard.press("Escape");
  await page.getByTestId("workspace-repo-feature").click();
  await page.getByTestId("workspace-menu").click();
  await page.getByTestId("archive-workspace").click();
  await page.getByTestId("archive-confirm").click();
  await gone(session, "workspace-repo-feature", "after archiving it");
  const project = await projectId(session);
  await runCommand(session, "remove this project", "project-remove");
  await visible(session, "remove-project-extensions", "with the fixture's notes saved");
  await page.getByTestId("remove-project-confirm").click();
  const trashed = join(session.home, "extensions", "verify.fixture", "data", project);
  await waitUntil(
    async () =>
      (await readFile(join(session.home, "..", "trash.txt"), "utf8").catch(() => "")).includes(
        trashed,
      ),
    waitMs,
    "removing the project never moved its extension data to the Trash",
  );
}

export const extensionsJourney: Journey = {
  name: "extensions",
  scenario: "extensions",
  async run(session) {
    await checkTabs(session);
    await checkNotes(session);
    await checkHostile(session);
    if (process.platform !== "win32") await checkQuit(session);
    await checkOff(session);
    await checkCentre(session);
    await session.screenshot("extensions");
    await checkInstall(session);
  },
};
