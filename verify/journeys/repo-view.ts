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
  const tile = shown.includes("tile-beta-1") ? "tile-beta-1" : "tile-alpha-1";
  const from = (await session.standInEvents()).length;
  await session.drag("drop", tile);
  await receivedOnce(session, from, "README.md");
  await showsOnlyIn(session, tile, "README.md");
}

async function run(session: AppSession): Promise<void> {
  const { page } = session;
  for (const [index, name] of workspaces.entries()) {
    await page.getByTestId(`workspace-repo-${name}`).click();
    await startClaude(session, index + 1);
  }
  const pids = await claudePids(session);

  await page.getByTestId("open-project-repo").click();
  await tileFocused(session, "delta-1", "once the repo view opened on the selected workspace");
  const opened = await shownTiles(session);
  for (const name of workspaces) {
    assert.ok(
      opened.includes(`tile-${name}-1`) || opened.includes(`strip-${name}-1`),
      `${name} was neither a tile nor a strip cell, it showed ${opened.join(", ")}`,
    );
  }

  await page.keyboard.press(`${modifier}+1`);
  await tileFocused(session, "alpha-1", "after the first tile's shortcut");
  const before = (await session.standInEvents()).length;
  await page.keyboard.type("one");
  await page.keyboard.press("Enter");
  await receivedOnce(session, before, "one");
  await stateIs(session, "tile-alpha-1", "working", "after a prompt in a tile");
  await waitUntil(
    async () => (await echoedIn(session, "> one")).includes("tile-alpha-1"),
    promptTimeoutMs,
    "alpha's tile never showed the prompt",
  );
  await page.keyboard.press("Escape");
  await terminalShows(session, "Interrupted.", "after Escape in a tile");
  await stateIs(session, "tile-alpha-1", "idle", "once Escape stopped the turn in a tile");
  await delay(settleMs);
  const input = await standInInput(session, before);
  assert.equal(input.split("one").length - 1, 1, "the prompt reached more than one tile");
  assert.deepEqual(
    await echoedIn(session, "> one"),
    ["tile-alpha-1"],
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

  await page.keyboard.press(`${modifier}+Enter`);
  await waitUntil(
    async () => (await shownTiles(session)).join(" ") === "tile-alpha-1",
    promptTimeoutMs,
    "the focused tile never filled the centre alone",
  );
  await tileFocused(session, "alpha-1", "while it filled the centre");
  await page.keyboard.press(`${modifier}+Enter`);
  await waitUntil(
    async () => (await shownTiles(session)).length === opened.length,
    promptTimeoutMs,
    "the other tiles never came back after the fill",
  );

  const beta = (await shownTiles(session)).includes("strip-beta-1")
    ? "strip-beta-1"
    : "tile-beta-1";
  await page.getByTestId(beta).click();
  await tileFocused(session, "beta-1", `after a click on ${beta}`);
  await page.keyboard.press(`${modifier}+1`);
  await tileFocused(session, "alpha-1", "before a file is dropped on a tile");
  await dropsOnOneTile(session);

  await page.keyboard.press(`${modifier}+1`);
  await tileFocused(session, "alpha-1", "before a second session starts in alpha");
  await page.keyboard.press(`${modifier}+T`);
  await tileFocused(session, "alpha-2", "once alpha's second session started");
  await terminalShows(session, "Claude Code stand-in", "in alpha's second session");
  const second = (await session.standInEvents()).length;
  await page.keyboard.type("two");
  await page.keyboard.press("Enter");
  await receivedOnce(session, second, "two");
  await stateIs(session, "tile-alpha-2", "working", "after a prompt in alpha's second session");
  await showsOnlyIn(session, "tile-alpha-2", "> two");
  await page.keyboard.press(`${modifier}+1`);
  await tileFocused(session, "alpha-1", "after going back to alpha's first session");
  await typesOnlyInto(session, "tile-alpha-1", "back");
  await page.keyboard.press(`${modifier}+2`);
  await tileFocused(session, "alpha-2", "after the second tile's shortcut");
  await typesOnlyInto(session, "tile-alpha-2", "again");

  await page.keyboard.press(`${modifier}+G`);
  await page.getByTestId("agents-view-board").click();
  let onBoard: string[] = [];
  await waitUntil(
    async () => {
      onBoard = await shownTiles(session);
      return workspaces.every((name) => onBoard.includes(`tile-repo-${name}-1`));
    },
    promptTimeoutMs,
    () => `the board never showed every session as a tile, it showed ${onBoard.join(", ")}`,
  );
  await page.getByTestId("tile-repo-delta-1").click();
  await tileFocused(session, "repo-delta-1", "after a click on its tile on the board");
  await typesOnlyInto(session, "tile-repo-delta-1", "board");

  await page.getByTestId("workspace-repo-gamma").click();
  await page.getByTestId("session-tabs").waitFor();
  await terminalFocused(session);
  await terminalShows(session, "Claude Code stand-in", "after leaving the repo view for gamma");
  const after = await claudePids(session);
  assert.equal(after.length, pids.length + 1, "the repo view started a Claude Code by itself");
  assert.ok(
    after.every((pid) => !processGone(pid)),
    "a Claude Code ended while the repo view laid out the tiles",
  );
  assert.deepEqual(session.consoleErrors, [], "the console logged errors");
}

export const repoViewJourney: Journey = { name: "repo-view", scenario: "repo-view", run };
