import assert from "node:assert/strict";
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { Page } from "playwright-core";
import type { AppSession } from "../driver.ts";
import type { Journey } from "../journeys.ts";
import {
  openPanel,
  openRail,
  standInInput,
  startClaude,
  stateIs,
  visible,
  waitUntil,
} from "./conditions.ts";

interface Row {
  path: string;
  state: string;
  text: string;
  current: boolean;
  unopened: boolean;
}

const waitMs = 15_000;
const backoffMs = 20_000;
const pollCapMs = 30_000;
const turnRefreshMs = 5000;
const branchRows: [string, string][] = [
  ["-dash.txt", "A"],
  ["README.md", "M"],
  ["caf\u{e9} notes.md", "R"],
  ["docs/new guide.md", "A"],
  ["it's new.txt", "A"],
  ["logo.bin", "A"],
  ["old.txt", "D"],
  ["report\u{202e}txt.md", "A"],
  ["src/app.ts", "M"],
  ["src/steps.ts", "M"],
];
const uncommittedRows = [
  "-dash.txt",
  "README.md",
  "it's new.txt",
  "logo.bin",
  "report\u{202e}txt.md",
];
const hostileApp =
  "export function greet(name: string) {\r\n" +
  '  const greeting = "Hello\u{200b}\u{17b4}";\n' +
  '  const p\u{430}ypal = "lone\rreturn";\n' +
  "  return `${greeting}, ${name}!`\u{37e}\n" +
  "}\n";

function worktree(session: AppSession): string {
  return join(session.home, "worktrees", "repo", "alpha");
}

async function rows(page: Page): Promise<Row[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-testid="changes-list"] button')].map(
      (row) => ({
        path: row.dataset["path"] ?? "",
        state: row.dataset["state"] ?? "",
        text: row.innerText,
        current: row.getAttribute("aria-selected") === "true",
        unopened: row.dataset["unopened"] === "true",
      }),
    ),
  );
}

async function nudge(page: Page): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
}

async function rowOf(
  session: AppSession,
  path: string,
  when: string,
  ask = true,
  limitMs = waitMs,
): Promise<Row> {
  let found: Row | undefined;
  if (ask) await nudge(session.page);
  await waitUntil(
    async () => {
      found = (await rows(session.page)).find((row) => row.path === path);
      return found !== undefined;
    },
    limitMs,
    `no row for ${path} appeared ${when}`,
  );
  if (found === undefined) throw new Error(`no row for ${path} ${when}`);
  return found;
}

async function select(session: AppSession, path: string): Promise<void> {
  await rowOf(session, path, "to select it", false);
  await session.page
    .locator(`[data-testid="changes-list"] button[data-path=${JSON.stringify(path)}]`)
    .click();
  await waitUntil(
    async () => (await rowOf(session, path, "while selecting it")).current,
    waitMs,
    `${path} never became the selected row`,
  );
}

async function sideText(page: Page, side: "original" | "modified"): Promise<string> {
  const lines = page.locator(`[data-testid="diff"] .editor.${side} .lines-content > .view-lines`);
  if ((await lines.count()) === 0) return "";
  return (await lines.first().innerText()).replaceAll("\u{a0}", " ");
}

async function modifiedShows(session: AppSession, text: string, when: string): Promise<void> {
  let shown = "";
  await waitUntil(
    async () => {
      shown = await sideText(session.page, "modified");
      return shown.includes(text);
    },
    waitMs,
    () =>
      `the modified side did not show ${JSON.stringify(text)} ${when}, it read ${JSON.stringify(shown.slice(0, 200))}`,
  );
}

async function dotIs(session: AppSession, path: string, shown: boolean, when: string) {
  await waitUntil(
    async () => (await rowOf(session, path, when)).unopened === shown,
    waitMs,
    `${path} ${shown ? "had no dot" : "kept its dot"} ${when}`,
  );
}

async function listsBranch(session: AppSession): Promise<void> {
  const { page } = session;
  await page.getByTestId("workspace-repo-alpha").click();
  await openRail(session);
  let listed: Row[] = [];
  await waitUntil(
    async () => {
      listed = await rows(page);
      return listed.length === branchRows.length;
    },
    waitMs,
    () => `Branch listed ${String(listed.length)} rows instead of ${String(branchRows.length)}`,
  );
  for (const [path, letter] of branchRows) {
    const row = listed.find((shown) => shown.path.normalize("NFC") === path.normalize("NFC"));
    assert.ok(row !== undefined, `Branch did not list ${JSON.stringify(path)}`);
    assert.equal(row.state, letter, `${JSON.stringify(path)} read ${row.state}, not ${letter}`);
  }
  const app = listed.find((row) => row.path === "src/app.ts");
  assert.ok(
    app?.text.includes("+2") && app.text.includes("−1"),
    `src/app.ts read ${app?.text ?? "nothing"}`,
  );
  const report = listed.find((row) => row.path.includes("report"));
  assert.ok(
    report?.text.includes("[U+202E]"),
    `the report row hid its direction override, it read ${JSON.stringify(report?.text)}`,
  );
}

async function listsCommits(session: AppSession): Promise<void> {
  await openPanel(session, "commits", "on a branch with commits");
  await visible(session, "commit-0", "in Commits");
}

async function showsDiffReadOnly(session: AppSession): Promise<void> {
  const { page } = session;
  await dotIs(session, "src/app.ts", true, "before it was opened");
  await select(session, "src/app.ts");
  await page.locator('[data-testid="diff"] .editor.original').waitFor({ timeout: waitMs });
  await modifiedShows(session, "greeting", "for src/app.ts");
  await dotIs(session, "src/app.ts", false, "once its diff was drawn");
  const before = await sideText(page, "modified");
  await page
    .locator('[data-testid="diff"] .editor.modified .lines-content > .view-lines')
    .first()
    .click();
  await page.waitForFunction(() => document.activeElement?.closest("[data-testid='diff']"));
  await page.keyboard.type("zz");
  await page.keyboard.press("Enter");
  assert.equal(await sideText(page, "modified"), before, "typing into the diff changed it");
  const violations = await page.evaluate((): unknown => Reflect.get(window, "policyViolations"));
  assert.deepEqual(violations, [], "the diff broke the content security policy");
}

async function announces(session: AppSession, text: string, when: string): Promise<void> {
  let said = "";
  await waitUntil(
    async () => {
      said = await session.page.getByTestId("changes-moved").innerText();
      return said === text;
    },
    waitMs,
    () => `Changes said ${JSON.stringify(said)} ${when}, not ${JSON.stringify(text)}`,
  );
}

async function selected(session: AppSession, path: string, when: string): Promise<void> {
  await waitUntil(
    async () => (await rowOf(session, path, when, false)).current,
    waitMs,
    `${path} was not the selected row ${when}`,
  );
}

async function reviewsByKeyboard(session: AppSession): Promise<void> {
  const { page } = session;
  await select(session, "src/app.ts");
  await page.keyboard.press("j");
  await selected(session, "src/steps.ts", "after j in the list");
  await modifiedShows(session, "step3 = 30;", "after j opened src/steps.ts");
  await page
    .locator('[data-testid="diff"] .editor.modified .line-insert')
    .first()
    .waitFor({ state: "attached", timeout: waitMs });
  await page.keyboard.press("n");
  await announces(session, "Change 1 of 6", "after the first n");
  for (let press = 0; press < 6; press += 1) await page.keyboard.press("n");
  await announces(session, "Change 6 of 6", "after n past the last change");
  await modifiedShows(session, "step88 = 880;", "at the last change");
  await page.keyboard.press("p");
  await announces(session, "Change 5 of 6", "after p");
  await modifiedShows(session, "step71 = 710;", "at the fifth change");
  await page.getByTestId("changes-reached").waitFor();
  await page
    .locator('[data-testid="diff"] .editor.modified .view-line')
    .filter({ hasText: "step71 = 710;" })
    .click();
  await page.getByTestId("changes-reached").waitFor({ state: "detached" });
  await page.keyboard.press("k");
  await selected(session, "src/app.ts", "after k in the diff");
  await page.waitForFunction(() => document.activeElement?.closest("[data-testid='diff']"));
}

async function stacksAllFiles(session: AppSession): Promise<void> {
  const { page } = session;
  const block = (path: string) =>
    page.locator(`[data-testid="diff-file"][data-path=${JSON.stringify(path)}]`);
  await select(session, "src/app.ts");
  await page.getByTestId("diff-all").click();
  await block("src/app.ts")
    .locator(".editor.modified .view-line")
    .filter({ hasText: "export function greet" })
    .first()
    .click();
  await page.keyboard.press("n");
  await announces(session, "Change 1 of 1", "after n in the stack");
  await page.keyboard.press("n");
  await selected(session, "src/steps.ts", "after n past the last change of src/app.ts");
  await page.getByTestId("changes-reached").filter({ hasText: "1/6" }).waitFor({ timeout: waitMs });
  await page.keyboard.press("p");
  await selected(session, "src/app.ts", "after p before the first change of src/steps.ts");
  await page.getByTestId("changes-reached").filter({ hasText: "1/1" }).waitFor({ timeout: waitMs });
  await page.getByTestId("diff-one").click();
  await page.getByTestId("diff-stack").waitFor({ state: "detached", timeout: waitMs });
}

async function listsUncommitted(session: AppSession): Promise<void> {
  const { page } = session;
  await page.getByTestId("changes-view-uncommitted").click();
  let listed: string[] = [];
  await waitUntil(
    async () => {
      listed = (await rows(page)).map((row) => row.path);
      return [...listed].sort().join("\n") === [...uncommittedRows].sort().join("\n");
    },
    waitMs,
    () => `Uncommitted listed ${JSON.stringify(listed)}`,
  );
}

async function dotsFollowWhatWasOpened(session: AppSession, folder: string): Promise<void> {
  const { page } = session;
  const path = "README.md";
  await dotIs(session, path, false, "with its diff in front");
  await page.getByTestId("session-tab-start").click();
  await page.getByTestId("start-session").waitFor();
  await dotIs(session, path, false, "once it was opened");
  await appendFile(join(folder, path), "A third line.\n");
  await dotIs(session, path, true, "after it changed behind the session");
  await page.getByTestId("diff-tab").click();
  await modifiedShows(session, "A third line.", "back in front");
  await dotIs(session, path, false, "after its diff came back to the front");
  assert.equal(await page.getByTestId("diff-tab").count(), 1, "a file opened a second diff tab");
  await page.getByTestId("session-tab-start").click();
}

async function followsTheDisk(session: AppSession, folder: string): Promise<void> {
  const { page } = session;
  await writeFile(join(folder, "live.txt"), "written while you watch\n");
  const live = await rowOf(session, "live.txt", "without any click", false, pollCapMs + waitMs);
  assert.equal(live.state, "A", `live.txt read ${live.state}, not A`);

  await select(session, "README.md");
  await appendFile(join(folder, "README.md"), "Another line.\n");
  await nudge(page);
  await waitUntil(
    async () => (await rowOf(session, "README.md", "after the append")).text.includes("+3"),
    waitMs,
    "README.md never counted +3 after the append",
  );
  await modifiedShows(session, "Another line.", "after the append");
  await dotsFollowWhatWasOpened(session, folder);
}

async function refreshesWhenATurnEnds(session: AppSession, folder: string): Promise<void> {
  const { page } = session;
  await startClaude(session, 1);
  await page.keyboard.type("look at the changes");
  await writeFile(join(folder, "turn-a.txt"), "a\n");
  await rowOf(session, "turn-a.txt", "before the turn ended");
  await delay(backoffMs);
  await writeFile(join(folder, "turn-b.txt"), "b\n");
  await page.keyboard.press("Enter");
  await rowOf(session, "turn-b.txt", "after the turn ended", false, turnRefreshMs);
  await stateIs(session, "session-tab-1", "done", "after the turn ended");
}

async function notesLine(session: AppSession, side: "original" | "modified", text: string) {
  await session.page
    .locator(`[data-testid="diff"] .editor.${side} .view-line`)
    .filter({ hasText: text })
    .click();
}

async function scrollsTo(session: AppSession, text: string): Promise<void> {
  const { page } = session;
  const pane = page.getByTestId("diff");
  const line = pane.locator(".editor.modified .view-line").filter({ hasText: text });
  await pane.hover();
  await waitUntil(
    async () => {
      const within = await pane.boundingBox();
      const box = (await line.count()) === 1 ? await line.boundingBox() : null;
      if (within === null) return false;
      const isBelow = box === null || box.y + 2 * box.height > within.y + within.height;
      if (isBelow) await page.mouse.wheel(0, 60);
      return !isBelow && box.y > within.y + box.height;
    },
    waitMs,
    `scrolling down never brought ${JSON.stringify(text)} into view`,
  );
}

async function keepsNote(session: AppSession, words: string, count: string): Promise<void> {
  const { page } = session;
  await page.keyboard.press("c");
  await visible(session, "note-box", "after c on a diff line");
  await page.keyboard.type(words);
  await page.keyboard.press(process.platform === "darwin" ? "Meta+Enter" : "Control+Enter");
  await page.getByTestId("note-box").waitFor({ state: "detached", timeout: waitMs });
  await page.getByTestId("notes-count").filter({ hasText: count }).waitFor({ timeout: waitMs });
}

async function picksNoteInView(session: AppSession, index: number, text: string): Promise<void> {
  const { page } = session;
  await select(session, "src/app.ts");
  await modifiedShows(session, "greeting", "before picking a note on another file");
  await page.getByTestId("note-row").nth(index).click();
  await modifiedShows(session, text, "after picking the note on it");
}

async function notesInlineOutOfView(session: AppSession): Promise<void> {
  const { page } = session;
  if (await page.getByTestId("diff-inline").isVisible()) {
    await page.getByTestId("diff-inline").click();
  }
  await scrollsTo(session, "step54 = 540;");
  await notesLine(session, "modified", "step54 = 540;");
  await page.evaluate(() => {
    const folds = '[data-testid="diff"] .editor.modified .diff-hidden-lines a';
    for (const fold of document.querySelectorAll<HTMLElement>(folds)) fold.click();
  });
  for (let press = 0; press < 8; press += 1) await page.keyboard.press("ArrowDown");
  await keepsNote(session, "Is this one used?", "3 notes");
  await page.keyboard.press("n");
  await page.keyboard.press("n");
  await modifiedShows(session, "step88 = 880;", "before noting the line it replaced");
  await page
    .locator('[data-testid="diff"] .line-delete .view-line')
    .filter({ hasText: "step88 = 88;" })
    .click();
  await keepsNote(session, "Keep this value.", "4 notes");
  await picksNoteInView(session, 2, "step62 = 62;");
  await picksNoteInView(session, 3, "step88 = 880;");
  const steps = join(worktree(session), "src", "steps.ts");
  const written = await readFile(steps, "utf8");
  await writeFile(steps, written.replace("step95 = 95;", "step95 = 950;"));
  await nudge(page);
  await waitUntil(
    async () => (await page.getByTestId("note-changed").count()) === 2,
    waitMs,
    "the notes on the changed file never said so, or one on its base did",
  );
}

async function addsNotesToThePrompt(session: AppSession): Promise<void> {
  const { page } = session;
  await page.getByTestId("changes-view-branch").click();
  await select(session, "src/steps.ts");
  await modifiedShows(session, "step3 = 30;", "before noting it");
  await notesLine(session, "modified", "step3 = 30;");
  await keepsNote(session, "Why 30 here?", "1 note");
  await page
    .locator('[data-testid="diff"] .editor.modified .review-noted')
    .first()
    .waitFor({ state: "attached", timeout: waitMs });
  await page.getByTestId("sidebar-toggle").click();
  await page.getByTestId("rail-hide").click();
  await waitUntil(
    async () =>
      ((await page.locator('[data-testid="diff"] .editor.original').boundingBox())?.width ?? 0) >
      100,
    waitMs,
    "the diff never showed both sides once the sidebar and the rail were hidden",
  );
  await notesLine(session, "original", "step3 = 3;");
  await keepsNote(session, "Was 3 wrong?\nCheck the callers.", "2 notes");
  await page.getByTestId("sidebar-show").click();
  await page.getByTestId("rail-show").click();
  await openRail(session);
  await select(session, "src/app.ts");
  await page.getByTestId("note-row").first().click();
  await selected(session, "src/steps.ts", "after picking a note on it");
  await notesInlineOutOfView(session);
  const before = (await session.standInEvents()).length;
  await page.getByTestId("notes-add").click();
  let typed = "";
  await waitUntil(
    async () => {
      typed = await standInInput(session, before);
      return typed.includes("Check the callers.") && typed.endsWith("\u001b[201~");
    },
    waitMs,
    () => `the notes never reached the prompt, it read ${JSON.stringify(typed)}`,
  );
  for (const line of [
    "Review notes on the changes in this folder.",
    "1. src/steps.ts, line 3, after the change. The file changed since this note.",
    "   Why 30 here?",
    "2. src/steps.ts, line 3, before the change, as on origin/main",
    "   Was 3 wrong?",
    "   Check the callers.",
    "3. src/steps.ts, line 62, after the change",
    "4. src/steps.ts, line 88, before the change, as on origin/main",
  ]) {
    assert.ok(
      typed.replaceAll("\r", "\n").includes(line),
      `the paste lacked ${JSON.stringify(line)}: ${JSON.stringify(typed)}`,
    );
  }
  assert.ok(
    typed.startsWith("\u001b[200~") && typed.endsWith("\u001b[201~"),
    `the paste was not one bracketed paste: ${JSON.stringify(typed)}`,
  );
  assert.equal(typed.split("\u001b[200~").length, 2, "the paste was split");
  assert.ok(
    !/[\r\n]$/u.test(typed.slice(0, -"\u001b[201~".length)),
    `the paste ended with a line break: ${JSON.stringify(typed)}`,
  );
  await page.getByTestId("notes-list").waitFor({ state: "detached", timeout: waitMs });
  await page.getByTestId("terminal").waitFor({ timeout: waitMs });
  await page.getByTestId("diff-tab").click();
  await page.getByTestId("notes-bring-back").click();
  await page.getByTestId("notes-count").filter({ hasText: "4 notes" }).waitFor({ timeout: waitMs });
}

async function revealsHiddenText(session: AppSession, folder: string): Promise<void> {
  const { page } = session;
  await writeFile(join(folder, "src", "app.ts"), hostileApp);
  await rowOf(session, "src/app.ts", "after src/app.ts was rewritten");
  await select(session, "src/app.ts");
  await modifiedShows(session, "[U+200B][U+17B4]", "for the zero-width space and the Khmer vowel");
  await modifiedShows(session, "␍", "for the carriage returns");
  let marks = 0;
  await waitUntil(
    async () => {
      marks = await page.locator('[data-testid="diff"] .editor.modified .look-alike').count();
      return marks === 2;
    },
    waitMs,
    () =>
      `the Cyrillic letter and the Greek question mark were marked ${String(marks)} times, not twice`,
  );
  const lastLine = await page.evaluate(() =>
    Math.max(
      ...[
        ...document.querySelectorAll<HTMLElement>(
          '[data-testid="diff"] .editor.modified .line-numbers',
        ),
      ].map((line) => Number(line.innerText) || 0),
    ),
  );
  const gitLines = hostileApp.split("\n").length;
  assert.equal(
    lastLine,
    gitLines,
    `the diff drew ${String(lastLine)} lines, git has ${String(gitLines)}`,
  );
}

async function opensHostileName(session: AppSession): Promise<void> {
  const { page } = session;
  await page.getByTestId("changes-view-branch").click();
  await select(session, "report\u{202e}txt.md");
  await page
    .locator('[data-testid="diff"][data-side="modified"]')
    .filter({ hasText: "direction" })
    .waitFor();
}

export const changesJourney: Journey = {
  name: "changes",
  scenario: "mixed-changes",
  async run(session) {
    const folder = worktree(session);
    await session.page.evaluate(() => {
      const violations: string[] = [];
      Reflect.set(window, "policyViolations", violations);
      document.addEventListener("securitypolicyviolation", (event) => {
        violations.push(event.violatedDirective);
      });
    });
    await listsBranch(session);
    await listsCommits(session);
    await showsDiffReadOnly(session);
    await reviewsByKeyboard(session);
    await stacksAllFiles(session);
    await listsUncommitted(session);
    await followsTheDisk(session, folder);
    await refreshesWhenATurnEnds(session, folder);
    await addsNotesToThePrompt(session);
    await revealsHiddenText(session, folder);
    await opensHostileName(session);
    assert.deepEqual(session.consoleErrors, [], "the window logged errors");
  },
};
