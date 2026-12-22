import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { Page } from "playwright-core";
import {
  buildApp,
  chooseOption,
  errorReason,
  folderTarget,
  generatedText,
  launchApp,
  pasteIntoFocus,
  LaunchFailure,
  readTree,
  withTimeout,
  type AppSession,
  type AppTarget,
} from "./driver.ts";
import { loadScenario } from "./scenario.ts";
import { terminalText } from "./terminal-screen.ts";
import { launchWeb } from "./web/web-session.ts";

interface StepContext {
  session: AppSession;
  screenshots: string[];
}
interface Step {
  step: string;
  timeoutMs: number;
  run: (context: StepContext) => Promise<unknown>;
}
interface StepResult {
  step: string;
  ok: boolean;
  value?: unknown;
  error?: string;
  output?: string;
  tree?: unknown;
}
interface Output {
  scenario: string;
  home: string | null;
  repo: string | null;
  steps: StepResult[];
  consoleErrors: string[];
  screenshots: string[];
  leftover?: string;
}
interface Arguments {
  scenario: string;
  target: AppTarget;
  realClaude: boolean;
  keep: boolean;
  steps: Step[];
}

const webPrefix = "web-";
const defaultSteps = ["wait-for=app-window", "tree", "shot=window"];
const textLimit = 2000;
const pasteLimit = 1_000_000;
const waitLimitMs = 60_000;
const stepTimeoutMs = 15_000;
const waitPollMs = 100;
const restartTimeoutMs = 75_000;

const noFocus = "nothing in the window has focus, click an element first";

function boundedInt(text: string, step: string, min: number, max: number): number {
  const value = Number(text);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${step} needs a whole number from ${String(min)} to ${String(max)}`);
  }
  return value;
}

async function focusedTestId(page: Page): Promise<string> {
  const testId = await page.evaluate(() => {
    const active = document.activeElement;
    if (active === null || active === document.body) return null;
    return active.closest("[data-testid]")?.getAttribute("data-testid") ?? "";
  });
  if (testId === null) throw new Error(noFocus);
  return testId;
}

async function shownText(page: Page, testId: string): Promise<string> {
  if (testId === "terminal" || testId === "answer-card-terminal") return terminalText(page, testId);
  const element = page.getByTestId(testId);
  return (await element.count()) === 0 ? "" : await element.first().innerText();
}

async function waitForText(page: Page, testId: string, text: string): Promise<void> {
  const deadline = Date.now() + waitLimitMs;
  for (;;) {
    const read = await shownText(page, testId);
    if (read.includes(text)) return;
    if (Date.now() >= deadline) {
      throw new Error(
        `${testId} did not show ${JSON.stringify(text)} within ${String(waitLimitMs / 1000)} seconds, it last read ${JSON.stringify(read.slice(-textLimit))}`,
      );
    }
    await delay(waitPollMs);
  }
}

async function waitForState(page: Page, testId: string, state: string): Promise<void> {
  const element = page.getByTestId(testId);
  const deadline = Date.now() + waitLimitMs;
  for (;;) {
    const read =
      (await element.count()) === 0 ? null : await element.first().getAttribute("data-state");
    if (read === state) return;
    if (Date.now() >= deadline) {
      throw new Error(
        `${testId} did not reach the state ${JSON.stringify(state)} within ${String(waitLimitMs / 1000)} seconds, it last read ${JSON.stringify(read)}`,
      );
    }
    await delay(waitPollMs);
  }
}

async function touch(page: Page, testId: string, distance: number): Promise<void> {
  const box = await page.getByTestId(testId).first().boundingBox();
  if (box === null) throw new Error(`${testId} is not on screen`);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const protocol = await page.context().newCDPSession(page);
  const move = (type: "touchStart" | "touchMove" | "touchEnd", down: number) =>
    protocol.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y: y + down }],
    });
  await move("touchStart", 0);
  if (distance !== 0) {
    for (let part = 1; part <= 10; part += 1) await move("touchMove", (distance * part) / 10);
  }
  await move("touchEnd", distance);
}

function coverBottom(covered: number): void {
  const viewport = window.visualViewport;
  if (viewport === null) return;
  Object.defineProperty(viewport, "height", {
    configurable: true,
    get: () => window.innerHeight - covered,
  });
  viewport.dispatchEvent(new Event("resize"));
}

async function paste(page: Page, text: string): Promise<string> {
  const target = await pasteIntoFocus(page, text);
  if (target === undefined) throw new Error(noFocus);
  return target;
}

function chosenFolder(session: AppSession, target: string): string | undefined {
  if (target === "cancel") return undefined;
  if (target === "repo") return session.repo;
  return session.folder(target);
}

function parseStep(raw: string): Step {
  const separator = raw.indexOf("=");
  const name = separator === -1 ? raw : raw.slice(0, separator);
  const value = separator === -1 ? "" : raw.slice(separator + 1);
  const step = (run: Step["run"], timeoutMs = stepTimeoutMs): Step => ({
    step: raw,
    timeoutMs,
    run,
  });
  const needsValue = (): string => {
    if (value === "") throw new Error(`step ${name} needs a value, as in ${name}=...`);
    return value;
  };
  switch (name) {
    case "tree":
      return step(({ session }) => readTree(session.page));
    case "text": {
      const testId = needsValue();
      return step(async ({ session }) => {
        const { page } = session;
        const read =
          testId === "terminal" || testId === "answer-card-terminal"
            ? await terminalText(page, testId)
            : await page.getByTestId(testId).innerText();
        return read.slice(0, textLimit);
      });
    }
    case "box": {
      const testId = needsValue();
      return step(async ({ session }) => {
        const element = session.page.getByTestId(testId);
        const box = (await element.isVisible()) ? await element.boundingBox() : null;
        if (box === null) throw new Error(`${testId} is not on screen`);
        return {
          x: Math.round(box.x),
          y: Math.round(box.y),
          width: Math.round(box.width),
          height: Math.round(box.height),
        };
      });
    }
    case "focused":
      return step(({ session }) =>
        session.page.evaluate(() => {
          const active = document.activeElement;
          if (active === null || active === document.body) return null;
          return active.closest("[data-testid]")?.getAttribute("data-testid") ?? "";
        }),
      );
    case "click": {
      const testId = needsValue();
      return step(({ session }) => session.page.getByTestId(testId).click());
    }
    case "hover": {
      const testId = needsValue();
      return step(({ session }) => session.page.getByTestId(testId).hover());
    }
    case "select": {
      const choice = needsValue();
      const separator = choice.indexOf(":");
      const testId = choice.slice(0, separator);
      const label = choice.slice(separator + 1);
      if (separator === -1 || testId === "" || label === "") {
        throw new Error("step select needs <testid>:<label>, as in select=workspace-start:main");
      }
      return step(async ({ session }) => {
        await chooseOption(session.page, testId, label);
      });
    }
    case "type": {
      const text = needsValue();
      return step(async ({ session }) => {
        const target = await focusedTestId(session.page);
        await session.page.keyboard.type(text);
        return target;
      });
    }
    case "press": {
      const key = needsValue();
      return step(({ session }) => session.page.keyboard.press(key));
    }
    case "paste": {
      const text = needsValue();
      return step(({ session }) => paste(session.page, text));
    }
    case "paste-size": {
      const size = boundedInt(needsValue(), name, 1, pasteLimit);
      return step(({ session }) => paste(session.page, generatedText(size)));
    }
    case "resize": {
      const match = /^(\d+)x(\d+)$/.exec(needsValue());
      if (match?.[1] === undefined || match[2] === undefined) {
        throw new Error("step resize needs <width>x<height>, as in resize=1280x800");
      }
      const width = boundedInt(match[1], name, 200, 8000);
      const height = boundedInt(match[2], name, 200, 8000);
      return step(({ session }) => session.page.setViewportSize({ width, height }));
    }
    case "theme": {
      const colorScheme = needsValue();
      if (colorScheme !== "light" && colorScheme !== "dark") {
        throw new Error("step theme needs light or dark");
      }
      return step(({ session }) => session.page.emulateMedia({ colorScheme }));
    }
    case "network": {
      const network = needsValue();
      if (network !== "on" && network !== "off") throw new Error("step network needs on or off");
      return step(({ session }) => session.page.context().setOffline(network === "off"));
    }
    case "touch": {
      const touch = needsValue();
      if (touch !== "on" && touch !== "off") throw new Error("step touch needs on or off");
      return step(async ({ session }) => {
        const protocol = await session.page.context().newCDPSession(session.page);
        await protocol.send("Emulation.setTouchEmulationEnabled", { enabled: touch === "on" });
      });
    }
    case "tap": {
      const testId = needsValue();
      return step(async ({ session }) => {
        await touch(session.page, testId, 0);
      });
    }
    case "swipe": {
      const [testId = "", distance = ""] = needsValue().split(":");
      const pixels = boundedInt(distance, name, -2000, 2000);
      return step(async ({ session }) => {
        await touch(session.page, testId, pixels);
      });
    }
    case "keyboard": {
      const height = boundedInt(needsValue(), name, 0, 2000);
      return step(({ session }) => session.page.evaluate(coverBottom, height));
    }
    case "safe-area": {
      const [top = "", bottom = ""] = needsValue().split(",");
      const insets = {
        top: boundedInt(top, name, 0, 200),
        bottom: boundedInt(bottom, name, 0, 200),
      };
      return step(async ({ session }) => {
        const protocol = await session.page.context().newCDPSession(session.page);
        await protocol.send("Emulation.setSafeAreaInsetsOverride", { insets });
      });
    }
    case "back":
      return step(({ session }) =>
        session.page.evaluate(
          () =>
            new Promise<void>((resolve) => {
              addEventListener("popstate", () => setTimeout(resolve), { once: true });
              setTimeout(resolve, 500);
              history.back();
            }),
        ),
      );
    case "wait": {
      const ms = boundedInt(needsValue(), name, 0, waitLimitMs);
      return step(() => delay(ms), ms + stepTimeoutMs);
    }
    case "wait-for": {
      const testId = needsValue();
      return step(
        ({ session }) =>
          session.page.getByTestId(testId).waitFor({ state: "visible", timeout: waitLimitMs }),
        waitLimitMs + stepTimeoutMs,
      );
    }
    case "wait-text": {
      const target = needsValue();
      const separator = target.indexOf(":");
      const testId = target.slice(0, separator);
      const text = target.slice(separator + 1);
      if (separator === -1 || testId === "" || text === "") {
        throw new Error("step wait-text needs <testid>:<text>, as in wait-text=terminal:Done.");
      }
      return step(
        ({ session }) => waitForText(session.page, testId, text),
        waitLimitMs + stepTimeoutMs,
      );
    }
    case "wait-state": {
      const target = needsValue();
      const separator = target.indexOf(":");
      const testId = target.slice(0, separator);
      const state = target.slice(separator + 1);
      if (separator === -1 || testId === "" || state === "") {
        throw new Error(
          "step wait-state needs <testid>:<state>, as in wait-state=session-tab-1:working",
        );
      }
      return step(
        ({ session }) => waitForState(session.page, testId, state),
        waitLimitMs + stepTimeoutMs,
      );
    }
    case "shot": {
      const shotName = needsValue();
      return step(async ({ session, screenshots }) => {
        const path = await session.screenshot(shotName);
        screenshots.push(path);
        return path;
      });
    }
    case "choose-folder": {
      const target = needsValue();
      if (!folderTarget.test(target)) {
        throw new Error("step choose-folder needs repo, cancel or a folder like alpha/src");
      }
      return step(({ session }) => session.answerFolderDialog(chosenFolder(session, target)));
    }
    case "choose-image": {
      const target = needsValue();
      if (!folderTarget.test(target) || target === "repo") {
        throw new Error("step choose-image needs cancel or a file like images/logo.png");
      }
      return step(({ session }) => session.answerImageDialog(chosenFolder(session, target)));
    }
    case "drop": {
      const target = needsValue();
      if (!folderTarget.test(target) || target === "cancel") {
        throw new Error("step drop needs repo or a folder like alpha/src");
      }
      return step(({ session }) =>
        session.dropFolder(target === "repo" ? session.repo : session.folder(target)),
      );
    }
    case "drag-over":
    case "drag-drop": {
      const testId = needsValue();
      return step(({ session }) => session.drag(name === "drag-over" ? "over" : "drop", testId));
    }
    case "mark":
      return step(({ session }) => session.mark(needsValue()));
    case "log":
      return step(({ session }) => session.standInEvents());
    case "links":
      return step(({ session }) => session.openedLinks());
    case "copies":
      return step(({ session }) => session.copiedNames());
    case "clipboard":
      return step(async ({ session }) => {
        await session.page.evaluate((text) => {
          if (!Reflect.has(window, "satelliteCopied"))
            throw new Error("that step needs a web scenario");
          Reflect.set(window, "satelliteClipboard", text);
        }, value);
      });
    case "updates":
      return step(({ session }) => session.updateLog());
    case "update-answer": {
      const answer = needsValue();
      if (!["none", "ready", "offline", "checksum", "read-only"].includes(answer)) {
        throw new Error("step update-answer needs none, ready, offline, checksum or read-only");
      }
      return step(({ session }) => session.answerUpdates(answer));
    }
    case "notices":
      return step(({ session }) => session.notices());
    case "restart":
      return step(async ({ session }) => {
        await session.relaunch();
        session.page.setDefaultTimeout(stepTimeoutMs);
      }, restartTimeoutMs);
    default:
      throw new Error(`unknown step ${raw}`);
  }
}

function parseArguments(argv: string[]): Arguments {
  const [scenario, ...rest] = argv;
  if (scenario === undefined || scenario.startsWith("--")) {
    throw new Error("name a scenario first, as in npm run verify -- default");
  }
  let target: AppTarget = { kind: "built" };
  let realClaude = false;
  let keep = false;
  const steps: Step[] = [];
  for (let index = 0; index < rest.length; index += 1) {
    const argument = rest[index] ?? "";
    if (argument === "--dev") target = { kind: "dev" };
    else if (argument === "--app") {
      index += 1;
      const executable = rest[index];
      if (executable === undefined) throw new Error("--app needs the path of an executable");
      target = { kind: "packaged", executable: resolve(executable) };
    } else if (argument === "--real-claude") realClaude = true;
    else if (argument === "--keep") keep = true;
    else if (argument.startsWith("--")) throw new Error(`unknown option ${argument}`);
    else steps.push(parseStep(argument));
  }
  if (scenario.startsWith(webPrefix) && (target.kind !== "built" || realClaude)) {
    throw new Error("a web scenario runs only the built web app, without options but --keep");
  }
  return {
    scenario,
    target,
    realClaude,
    keep,
    steps: steps.length > 0 ? steps : defaultSteps.map(parseStep),
  };
}

async function runSteps(
  session: AppSession,
  steps: Step[],
): Promise<StepContext & { results: StepResult[] }> {
  const context: StepContext = { session, screenshots: [] };
  const results: StepResult[] = [];
  for (const { step, timeoutMs, run } of steps) {
    try {
      const value = await withTimeout(run(context), timeoutMs, `step ${step}`);
      results.push(value === undefined ? { step, ok: true } : { step, ok: true, value });
    } catch (error) {
      const tree = await readTree(session.page).catch((treeError: unknown) =>
        errorReason(treeError),
      );
      results.push({ step, ok: false, error: errorReason(error), tree });
      break;
    }
  }
  return { ...context, results };
}

function print(output: Output): boolean {
  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
  return output.steps.every((result) => result.ok) && output.leftover === undefined;
}

function failed(scenario: string, step: string, error: unknown): Output {
  const output: Output = {
    scenario,
    home: null,
    repo: null,
    steps: [{ step, ok: false, error: errorReason(error) }],
    consoleErrors: [],
    screenshots: [],
  };
  if (!(error instanceof LaunchFailure)) return output;
  return {
    ...output,
    home: error.home ?? null,
    repo: error.repo ?? null,
    steps: [{ step, ok: false, error: errorReason(error), output: error.output, tree: error.tree }],
    consoleErrors: error.consoleErrors,
  };
}

async function main(): Promise<boolean> {
  let args: Arguments;
  try {
    args = parseArguments(process.argv.slice(2));
    if (args.target.kind === "packaged" && (await loadScenario(args.scenario)).scenario.vercel) {
      throw new Error(
        "a scenario with a vercel stand-in runs only a built app, since a packaged one proves its web app's login on the real address",
      );
    }
  } catch (error) {
    return print(failed(process.argv[2] ?? "", "arguments", error));
  }
  if (args.target.kind === "built") {
    try {
      await buildApp();
    } catch (error) {
      return print(failed(args.scenario, "build", error));
    }
  }
  let session: AppSession;
  try {
    session = args.scenario.startsWith(webPrefix)
      ? await launchWeb(args.scenario, args.keep)
      : await launchApp(args);
  } catch (error) {
    return print(failed(args.scenario, "launch", error));
  }
  session.page.setDefaultTimeout(stepTimeoutMs);
  const { results, screenshots } = await runSteps(session, args.steps);
  const output: Output = {
    scenario: args.scenario,
    home: session.home,
    repo: session.repo,
    steps: results,
    consoleErrors: session.consoleErrors,
    screenshots,
  };
  try {
    const { leftover } = await session.close();
    if (leftover !== undefined) output.leftover = leftover;
  } catch (error) {
    results.push({ step: "close", ok: false, error: errorReason(error) });
  }
  return print(output);
}

process.exitCode = (await main()) ? 0 : 1;
