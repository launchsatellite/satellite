import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import type { AppSession } from "../driver.ts";
import type { Journey } from "../journeys.ts";
import { withoutGitVariables } from "../repo-recipe.ts";
import {
  gone,
  inboxCountIs,
  openInbox,
  openRail,
  startClaude,
  terminalFocused,
  visible,
  waitUntil,
} from "./conditions.ts";

const waitMs = 15_000;
const commandModifier = process.platform === "darwin" ? "Meta" : "Control+Shift";
const zoomModifier = process.platform === "darwin" ? "Meta" : "Control";
const execute = promisify(execFile);
const hostileProject = "beta‮lonrev";
const shownHostileProject = "beta[U+202E]lonrev";
const longName = "a-long-workspace-name-that-meets-the-strip-edge";

async function textIs(
  session: AppSession,
  testId: string,
  expected: string,
  when: string,
): Promise<void> {
  let shown = "";
  await waitUntil(
    async () => {
      const found = session.page.getByTestId(testId);
      shown = (await found.count()) === 0 ? "nothing" : (await found.innerText()).trim();
      shown = shown.replace(/\s+/g, " ");
      return shown === expected;
    },
    waitMs,
    () => `${testId} read "${shown}" instead of "${expected}" ${when}`,
  );
}

async function dragsIn(session: AppSession, testId: string): Promise<void> {
  const drag = await session.page.getByTestId(testId).getAttribute("data-drag");
  assert.equal(drag, "true", `${testId} is not a drag area`);
}

async function checkCommands(session: AppSession): Promise<void> {
  await visible(session, "start-page", "with nothing selected");
  await dragsIn(session, "sidebar-top");
  await session.page.getByTestId("workspace-repo-hostile").click();
  await textIs(session, "workspace-title", "repo / hostile", "on the hostile workspace");
  await dragsIn(session, "workspace-header");
  await session.page.getByTestId("sidebar-new-workspace").click();
  await visible(session, "new-workspace-page", "after the New workspace button");
  await session.page.keyboard.press("Escape");
  await gone(session, "new-workspace-page", "after closing it");
  await session.page.getByTestId("open-command-menu").click();
  await visible(session, "palette", "after the command menu row");
  assert.equal(
    await session.page.getByTestId("sidebar-top").getAttribute("data-drag"),
    "false",
    "the sidebar's top row stayed a drag area under the command menu",
  );
  await session.page.keyboard.press("Escape");
  await gone(session, "palette", "after closing it");
  await session.page.keyboard.press(`${commandModifier}+P`);
  await session.page.getByTestId(`switch-repo-${longName}`).click();
  await textIs(session, "workspace-title", `repo / ${longName}`, "after the switcher");
}

async function checkMenu(session: AppSession): Promise<void> {
  const { keyboard } = session.page;
  const menu = session.page.getByTestId("workspace-menu");
  await menu.focus();
  await keyboard.press("Enter");
  await visible(session, "copy-branch", "once the menu opened from the keyboard");
  await waitUntil(
    () => session.page.getByTestId("copy-branch").evaluate((item) => item.matches(":focus")),
    waitMs,
    "the menu never focused its first item",
  );
  await keyboard.press("Enter");
  await waitUntil(
    async () => (await session.copiedNames()).length > 0,
    waitMs,
    "Copy branch name copied nothing",
  );
  assert.deepEqual(await session.copiedNames(), [longName]);
  await gone(session, "copy-branch", "after the copy");
  await waitUntil(
    () => menu.evaluate((button) => button.matches(":focus")),
    waitMs,
    "focus never returned to the menu button",
  );
}

async function checkInbox(session: AppSession): Promise<void> {
  await session.page.getByTestId("workspace-repo-main").click();
  await startClaude(session, 1);
  await session.page.keyboard.press("Enter");
  await session.page.getByTestId("workspace-repo-hostile").click();
  await inboxCountIs(session, "1", "once main needed you");
  await session.screenshot("sidebar-needs-you");
  await openInbox(session);
  await session.page.getByTestId("inbox-repo-main").click();
  await textIs(session, "workspace-title", "repo / main", "after the Inbox item");
  await terminalFocused(session);
  await session.page.keyboard.type("y");
  await inboxCountIs(session, "0", "once answered");
}

async function checkHostileProject(session: AppSession): Promise<void> {
  const folder = join(dirname(session.folder("x")), hostileProject);
  const env = { ...withoutGitVariables(process.env), ...session.gitEnv };
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "README.md"), "# Hostile\n");
  for (const args of [
    ["init", "-b", "main"],
    ["add", "."],
    ["commit", "-m", "first commit"],
  ]) {
    await execute("git", args, { cwd: folder, env });
  }
  await session.answerFolderDialog(folder);
  await session.page.keyboard.press(`${commandModifier}+O`);
  await visible(session, `workspace-${hostileProject}-main`, "after adding the hostile repo");
  await session.page.getByTestId(`workspace-${hostileProject}-main`).click();
  await textIs(session, "workspace-title", `${shownHostileProject} / main`, "on the hostile repo");
}

async function showFromMenu(session: AppSession, words: string, command: string): Promise<void> {
  await session.page.keyboard.press(`${commandModifier}+K`);
  await session.page.getByTestId("palette-input").fill(words);
  await visible(session, `command-${command}`, "in the command menu");
  await session.page.keyboard.press("Enter");
}

async function panelFocused(session: AppSession, id: string, when: string): Promise<void> {
  await waitUntil(
    () =>
      session.page.evaluate((header) => {
        const focused = document.activeElement;
        return focused?.id === header && focused.getAttribute("aria-expanded") === "true";
      }, `panel-${id}`),
    waitMs,
    `${id} was not open with its header focused ${when}`,
  );
}

async function checkRail(session: AppSession): Promise<void> {
  const { page } = session;
  await page.getByTestId("workspace-repo-hostile").click();
  await openRail(session);
  await page.getByTestId("panel-files").click();
  await page.getByTestId("rail-hide").click();
  await visible(session, "rail-show", "once the rail was hidden");
  await showFromMenu(session, "show the files", "files-show");
  await panelFocused(session, "files", "from a hidden rail");
  await page.getByTestId("workspace-repo-main").click();
  await page.getByTestId("panel-files").click();
  await page.getByTestId("menu-project-repo").click();
  await page.getByTestId("menu-project-repo-agents").click();
  await page.getByTestId("agents-view-board").click();
  await visible(session, "rail-open", "on the Board of the project's agents");
  await showFromMenu(session, "show the files", "files-show");
  await panelFocused(session, "files", "from a folded rail");
}

async function sidebarShown(session: AppSession): Promise<boolean> {
  return session.page.getByTestId("column-sidebar").isVisible();
}

async function pixelRatio(session: AppSession): Promise<number> {
  return session.page.evaluate(() => devicePixelRatio);
}

async function checkSidebar(session: AppSession): Promise<void> {
  await session.page.getByTestId("sidebar-toggle").click();
  await waitUntil(async () => !(await sidebarShown(session)), waitMs, "the sidebar stayed");
  await waitUntil(
    async () => {
      const saved: unknown = JSON.parse(
        await readFile(join(session.home, "interface.json"), "utf8"),
      );
      return (
        typeof saved === "object" && saved !== null && Reflect.get(saved, "sidebar") === "hidden"
      );
    },
    waitMs,
    "interface.json never recorded the hidden sidebar",
  );
  const actual = await pixelRatio(session);
  await session.page.keyboard.press(`${zoomModifier}+Equal`);
  await waitUntil(async () => (await pixelRatio(session)) > actual, waitMs, "zoom in did nothing");
  const zoomed = await pixelRatio(session);
  await session.relaunch();
  await visible(session, "sidebar-show", "after the restart");
  assert.equal(await pixelRatio(session), zoomed, "the size was forgotten after a restart");
  assert.ok(!(await sidebarShown(session)), "the sidebar came back after a restart");
  if (process.platform === "darwin") {
    let left = 0;
    await waitUntil(
      async () => {
        const box = await session.page.getByTestId("sidebar-show").boundingBox();
        if (box !== null) left = Math.round(box.x * (zoomed / actual));
        return box !== null;
      },
      waitMs,
      "the toggle never had a place in the window",
    );
    assert.ok(left >= 76, `the toggle sat at ${String(left)}, under the traffic lights`);
  }
  await session.page.keyboard.press(`${zoomModifier}+Minus`);
  await waitUntil(
    async () => (await pixelRatio(session)) === actual,
    waitMs,
    "zoom out did not bring the size back",
  );
  await session.page.getByTestId("sidebar-show").click();
  await waitUntil(() => sidebarShown(session), waitMs, "the button left it hidden");
}

export const frameJourney: Journey = {
  name: "frame",
  scenario: "title-bar",
  async run(session) {
    await visible(session, "sidebar-top", "at launch");
    await checkCommands(session);
    await checkMenu(session);
    await checkInbox(session);
    await checkRail(session);
    await checkHostileProject(session);
    await checkSidebar(session);
    assert.deepEqual(session.consoleErrors, [], "the window logged console errors");
  },
};
