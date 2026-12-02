import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import type { AppSession } from "../driver.ts";
import type { Journey } from "../journeys.ts";
import { terminalText } from "../terminal-screen.ts";
import {
  claudePids,
  processGone,
  promptTimeoutMs,
  standInInput,
  startClaude,
  stateIs,
  terminalFocused,
  waitUntil,
} from "./conditions.ts";

const workspaces = ["alpha", "beta", "gamma", "delta"];
const settleMs = 1_000;
const modifier = process.platform === "darwin" ? "Meta" : "Control+Shift";
const adding = process.platform === "darwin" ? "Meta" : "Control";

async function shownTiles(session: AppSession): Promise<string[]> {
  return session.page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("[data-testid^='tile-'], [data-testid^='strip-']")]
      .filter(
        (element) =>
          element.getAttribute("data-testid") !== "tile-strip" && element.checkVisibility(),
      )
      .map((element) => element.getAttribute("data-testid") ?? ""),
  );
}

async function tileFocused(session: AppSession, name: string, when: string): Promise<void> {
  let current: string | null = null;
  await waitUntil(
    async () => {
      current = await session.page.evaluate(() => {
        const tile = document.activeElement?.closest("[data-testid^='tile-']");
        const marked =
          tile?.getAttribute("aria-current") === "true" &&
          tile.querySelector("[data-testid='terminal']") !== null;
        return marked ? tile.getAttribute("data-testid") : null;
      });
      return current === `tile-${name}`;
    },
    promptTimeoutMs,
    () => `${name} never took the focus ${when}, the keys went to ${String(current)}`,
  );
}

async function tileCurrent(session: AppSession, name: string, when: string): Promise<void> {
  await waitUntil(
    () =>
      session.page.evaluate((testId) => {
        const tile = document.querySelector(`[data-testid='${testId}']`);
        if (tile?.getAttribute("aria-current") !== "true") return false;
        const terminal = tile.querySelector("[data-testid='terminal']");
        return terminal === null || terminal.contains(document.activeElement);
      }, `tile-${name}`),
    promptTimeoutMs,
    () => `${name} never became the focused tile with the keys ${when}`,
  );
}

async function terminalShows(session: AppSession, text: string, when: string): Promise<void> {
  let read = "";
  await waitUntil(
    async () => {
      read = await terminalText(session.page);
      return read.includes(text);
    },
    promptTimeoutMs,
    () => `the terminal never showed ${JSON.stringify(text)} ${when}, it read ${read.slice(-300)}`,
  );
}

async function receivedOnce(session: AppSession, from: number, text: string): Promise<void> {
  await waitUntil(
    async () => (await standInInput(session, from)).includes(text),
    promptTimeoutMs,
    `no stand-in received ${JSON.stringify(text)}`,
  );
  const input = await standInInput(session, from);
  assert.equal(
    input.split(text).length - 1,
    1,
    `${JSON.stringify(text)} reached more than one tile`,
  );
}

async function echoedIn(session: AppSession, text: string): Promise<string[]> {
  return session.page.evaluate((wanted) => {
    interface Line {
      translateToString: () => string;
    }
    interface Host extends HTMLElement {
      terminal?: {
        buffer: { active: { length: number; getLine: (row: number) => Line | undefined } };
      };
    }
    return [...document.querySelectorAll<HTMLElement>("[data-testid^='tile-']")].flatMap((tile) => {
      const buffer = tile.querySelector<Host>("[data-renderer]")?.terminal?.buffer.active;
      if (buffer === undefined) return [];
      const rows = Array.from({ length: buffer.length }, (_, row) => buffer.getLine(row));
      const shown = rows.map((line) => line?.translateToString() ?? "").join("");
      return shown.includes(wanted) ? [tile.getAttribute("data-testid") ?? ""] : [];
    });
  }, text);
}

async function showsOnlyIn(session: AppSession, tile: string, text: string): Promise<void> {
  let echoed: string[] = [];
  await waitUntil(
    async () => {
      echoed = await echoedIn(session, text);
      return echoed.join(" ") === tile;
    },
    promptTimeoutMs,
    () => `${text}, meant for ${tile}, showed in ${echoed.join(", ") || "no tile"}`,
  );
}

async function typesOnlyInto(session: AppSession, tile: string, text: string): Promise<void> {
  const from = (await session.standInEvents()).length;
  await session.page.keyboard.type(text);
  await receivedOnce(session, from, text);
  await showsOnlyIn(session, tile, text);
}

async function dropsOnOneTile(session: AppSession): Promise<void> {
  const shown = await shownTiles(session);
  const tile = shown.includes("tile-repo-beta-1") ? "tile-repo-beta-1" : "tile-repo-alpha-1";
  const from = (await session.standInEvents()).length;
  await session.drag("drop", tile);
  await receivedOnce(session, from, "README.md");
  await showsOnlyIn(session, tile, "README.md");
}

async function listedRows(session: AppSession): Promise<string[]> {
  return session.page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("[data-testid='agents-page'] ul button")]
      .filter((element) => element.checkVisibility())
      .map((element) => element.getAttribute("data-testid") ?? ""),
  );
}

async function rowsAre(session: AppSession, wanted: readonly string[], when: string) {
  let rows: string[] = [];
  await waitUntil(
    async () => {
      rows = await listedRows(session);
      return rows.toSorted().join(" ") === wanted.toSorted().join(" ");
    },
    promptTimeoutMs,
    () => `Agents listed ${rows.join(", ")} instead of ${wanted.join(", ")} ${when}`,
  );
}

async function tilesAre(session: AppSession, wanted: readonly string[], when: string) {
  let shown: string[] = [];
  await waitUntil(
    async () => {
      shown = await shownTiles(session);
      return shown.toSorted().join(" ") === wanted.toSorted().join(" ");
    },
    promptTimeoutMs,
    () => `the board showed ${shown.join(", ")} instead of ${wanted.join(", ")} ${when}`,
  );
}

async function pressed(session: AppSession, chips: readonly string[], when: string) {
  let on: string[] = [];
  await waitUntil(
    async () => {
      on = await session.page.evaluate(() =>
        [...document.querySelectorAll("[data-testid='agents-filter'] [aria-pressed='true']")].map(
          (chip) => chip.getAttribute("data-testid") ?? "",
        ),
      );
      return on.toSorted().join(" ") === chips.toSorted().join(" ");
    },
    promptTimeoutMs,
    () => `the chips on were ${on.join(", ")} instead of ${chips.join(", ")} ${when}`,
  );
}

async function chipReads(session: AppSession, chip: string, words: string) {
  const label = await session.page.getByTestId(chip).getAttribute("aria-label");
  assert.ok(label?.startsWith(words) === true, `${chip} read ${String(label)}, not ${words}`);
}

async function titleHolds(session: AppSession, testId: string, text: string, when: string) {
  let read = "";
  await waitUntil(
    async () => {
      read = await session.page.getByTestId(testId).innerText();
      return read.includes(text);
    },
    promptTimeoutMs,
    () => `${testId} read ${JSON.stringify(read)}, not ${text}, ${when}`,
  );
}

async function filterTheList(session: AppSession, every: readonly string[]): Promise<void> {
  const { page } = session;
  const ofRepo = every.filter((row) => row.startsWith("agent-repo-"));
  await page.keyboard.press(`${modifier}+G`);
  await rowsAre(session, every, "on Agents with All");
  await chipReads(session, "filter-all", "All, 5 sessions");
  await chipReads(session, "filter-repo", "repo, 4 sessions");
  await chipReads(session, "filter-other", "other, 1 session");
  for (const project of ["repo", "other"]) {
    assert.equal(
      await page.locator(`[data-testid='agents-page'] section[aria-label='${project}']`).count(),
      1,
      `the list had no group for ${project} while two projects showed`,
    );
  }
  await session.screenshot("agents-filter-list-all");

  await page.getByTestId("filter-repo").click();
  await rowsAre(session, ofRepo, "with repo alone");
  await pressed(session, ["filter-repo"], "after a click on repo");
  await titleHolds(session, "breadcrumb", "repo", "with repo alone");
  await session.screenshot("agents-filter-list-repo");

  await page.getByTestId("filter-other").click({ modifiers: [adding] });
  await rowsAre(session, every, `after ${adding} click on other`);
  await pressed(session, ["filter-repo", "filter-other"], `after ${adding} click on other`);
  await page.getByTestId("filter-other").click({ modifiers: [adding] });
  await rowsAre(session, ofRepo, `after a second ${adding} click on other`);

  await page.getByTestId("filter-all").click();
  await rowsAre(session, every, "after All");
  await pressed(session, ["filter-all"], "after All");
  await page.getByTestId("filter-other").click();
  await rowsAre(session, ["agent-other-main-1"], "with other alone");
  await page.getByTestId("filter-other").click();
  await pressed(session, ["filter-all"], "after a second click on the only chip on");
}

async function filterTheBoard(session: AppSession, pids: readonly number[]): Promise<void> {
  const { page } = session;
  const every = ["other-main-1", ...workspaces.map((name) => `repo-${name}-1`)];
  await page.getByTestId("agents-view-board").click();
  await tilesAre(
    session,
    every.map((key) => `tile-${key}`),
    "on the Board with All",
  );
  await session.screenshot("agents-filter-board-all");
  await page.getByTestId("take-off-repo-delta-1").click();
  await tilesAre(
    session,
    every.map((key) => (key === "repo-delta-1" ? "strip-repo-delta-1" : `tile-${key}`)),
    "once delta left All's board",
  );
  await tileCurrent(session, "repo-alpha-1", "once delta's minus moved the focus to the next tile");

  await page.getByTestId("filter-repo").focus();
  await page.keyboard.press(`${adding}+Enter`);
  await pressed(session, ["filter-repo"], `after ${adding}+Enter on the focused repo chip`);
  await tilesAre(
    session,
    workspaces.map((name) => `tile-repo-${name}-1`),
    `after ${adding}+Enter on the repo chip, which must not fill the board`,
  );
  const holder = await page.evaluate(() => {
    const held = document.activeElement;
    return held?.closest("[data-testid]")?.getAttribute("data-testid") ?? held?.tagName ?? "none";
  });
  assert.equal(
    holder,
    "filter-repo",
    `the repo chip lost the focus to ${holder} before the second ${adding}+Enter`,
  );
  await page.keyboard.press(`${adding}+Enter`);
  await pressed(session, ["filter-all"], `after a second ${adding}+Enter on the repo chip`);
  await tilesAre(
    session,
    every.map((key) => (key === "repo-delta-1" ? "strip-repo-delta-1" : `tile-${key}`)),
    "back on All after the keyboard",
  );

  await page.getByTestId("filter-other").click();
  await tilesAre(session, ["tile-other-main-1"], "with other alone");
  await titleHolds(session, "workspace-title", "other", "on the Board with other alone");
  await page.getByTestId("tile-other-main-1").click();
  await tileFocused(session, "other-main-1", "after a click on its tile with other alone");
  await typesOnlyInto(session, "tile-other-main-1", "alone");

  await page.getByTestId("filter-all").click();
  await tilesAre(
    session,
    every.map((key) => (key === "repo-delta-1" ? "strip-repo-delta-1" : `tile-${key}`)),
    "back on All, which kept delta in its strip",
  );
  await page.getByTestId("tile-repo-beta-1").click();
  await page.keyboard.press(`${modifier}+Enter`);
  await tilesAre(session, ["tile-repo-beta-1"], "once beta filled the board back on All");
  await tileFocused(session, "repo-beta-1", "while it filled the board back on All");
  await typesOnlyInto(session, "tile-repo-beta-1", "still");
  await page.keyboard.press(`${modifier}+Enter`);
  const after = await claudePids(session);
  assert.deepEqual(after, pids, "switching the filter started a Claude Code");
  assert.ok(
    after.every((pid) => !processGone(pid)),
    "a Claude Code ended while the filter changed",
  );
}

async function run(session: AppSession): Promise<void> {
  const { page } = session;
  await session.answerFolderDialog(session.folder("other"));
  await page.keyboard.press(`${modifier}+O`);
  await page.getByTestId("workspace-other-main").click();
  await startClaude(session, 1);
  for (const [index, name] of workspaces.entries()) {
    await page.getByTestId(`workspace-repo-${name}`).click();
    await startClaude(session, index + 2);
  }
  const pids = await claudePids(session);

  await filterTheList(session, [
    "agent-other-main-1",
    ...workspaces.map((name) => `agent-repo-${name}-1`),
  ]);
  await filterTheBoard(session, pids);

  await page.getByTestId("menu-project-repo").click();
  await page.getByTestId("menu-project-repo-agents").click();
  await tilesAre(
    session,
    workspaces.map((name) => `tile-repo-${name}-1`),
    "once the project's menu opened its agents",
  );
  await pressed(session, ["filter-repo"], "once the project's menu opened its agents");
  await tileFocused(session, "repo-beta-1", "once the project's agents opened on beta");

  await page.keyboard.press(`${modifier}+1`);
  await tileFocused(session, "repo-alpha-1", "after the first tile's shortcut");
  const before = (await session.standInEvents()).length;
  await page.keyboard.type("one");
  await page.keyboard.press("Enter");
  await receivedOnce(session, before, "one");
  await stateIs(session, "tile-repo-alpha-1", "working", "after a prompt in a tile");
  await waitUntil(
    async () => (await echoedIn(session, "> one")).includes("tile-repo-alpha-1"),
    promptTimeoutMs,
    "alpha's tile never showed the prompt",
  );
  await page.keyboard.press("Escape");
  await terminalShows(session, "Interrupted.", "after Escape in a tile");
  await stateIs(session, "tile-repo-alpha-1", "idle", "once Escape stopped the turn in a tile");
  await delay(settleMs);
  const input = await standInInput(session, before);
  assert.equal(input.split("one").length - 1, 1, "the prompt reached more than one tile");
  assert.deepEqual(
    await echoedIn(session, "> one"),
    ["tile-repo-alpha-1"],
    "the prompt showed in another tile than alpha",
  );
  const keysFrom = (await session.standInEvents()).length;
  await page.keyboard.press("Control+U");
  await receivedOnce(session, keysFrom, "\u0015");
  const altFrom = (await session.standInEvents()).length;
  await page.keyboard.press("Alt+ArrowLeft");
  await waitUntil(
    async () => (await standInInput(session, altFrom)) !== "",
    promptTimeoutMs,
    "Alt+ArrowLeft never reached Claude Code in a tile",
  );

  const opened = await shownTiles(session);
  await page.keyboard.press(`${modifier}+Enter`);
  await tilesAre(session, ["tile-repo-alpha-1"], "once the focused tile filled the centre");
  await tileFocused(session, "repo-alpha-1", "while it filled the centre");
  await page.keyboard.press(`${modifier}+Enter`);
  await tilesAre(session, opened, "after the fill");

  await page.getByTestId("tile-repo-beta-1").click();
  await tileFocused(session, "repo-beta-1", "after a click on beta's tile");
  await page.keyboard.press(`${modifier}+1`);
  await tileFocused(session, "repo-alpha-1", "before a file is dropped on a tile");
  await dropsOnOneTile(session);

  await page.getByTestId("workspace-other-main").click();
  await page.getByTestId("session-tabs").waitFor();
  await page.keyboard.press(`${modifier}+K`);
  await page.getByTestId("palette-input").fill("show its agents");
  await page.getByTestId("command-project-agents").waitFor();
  await page.keyboard.press("Enter");
  await tilesAre(session, ["tile-other-main-1"], "after Show its agents on other");
  await pressed(session, ["filter-other"], "after Show its agents on other");
  await tileFocused(session, "other-main-1", "after Show its agents on other");
  await typesOnlyInto(session, "tile-other-main-1", "shown");
  await session.screenshot("agents-filter-board-other");

  await page.getByTestId("workspace-repo-gamma").click();
  await page.getByTestId("session-tabs").waitFor();
  await terminalFocused(session);
  await terminalShows(session, "Claude Code stand-in", "after leaving the Board for gamma");
  const after = await claudePids(session);
  assert.deepEqual(after, pids, "Agents or its filter started a Claude Code by itself");
  assert.ok(
    after.every((pid) => !processGone(pid)),
    "a Claude Code ended while Agents laid out the tiles",
  );
  assert.deepEqual(session.consoleErrors, [], "the console logged errors");
}

export const agentsFilterJourney: Journey = {
  name: "agents-filter",
  scenario: "agents-filter",
  run,
};
