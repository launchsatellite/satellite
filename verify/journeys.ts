import { resolve } from "node:path";
import {
  buildApp,
  errorReason,
  launchApp,
  withTimeout,
  type AppSession,
  type AppTarget,
} from "./driver.ts";
import { agentsFilterJourney } from "./journeys/agents-filter.ts";
import { boundaryJourney } from "./journeys/boundary.ts";
import { changesJourney } from "./journeys/changes.ts";
import { claudeSettingsJourney } from "./journeys/claude-settings.ts";
import { conflictsJourney } from "./journeys/conflicts.ts";
import { crashJourney } from "./journeys/crash.ts";
import { filesJourney } from "./journeys/files.ts";
import { frameJourney } from "./journeys/frame.ts";
import { guideJourney } from "./journeys/guide.ts";
import { hostileFileJourney } from "./journeys/hostile-file.ts";
import { inboxJourney } from "./journeys/inbox.ts";
import { launchJourney } from "./journeys/launch.ts";
import { missingJourney } from "./journeys/missing.ts";
import { processesJourney } from "./journeys/processes.ts";
import { projectsJourney } from "./journeys/projects.ts";
import { pullRequestJourney } from "./journeys/pull-request.ts";
import { quitJourney } from "./journeys/quit.ts";
import { sessionsJourney } from "./journeys/sessions.ts";
import { settingsJourney } from "./journeys/settings.ts";
import { workspacesJourney } from "./journeys/workspaces.ts";
import { codexJourney } from "./journeys/codex.ts";
import { grokJourney } from "./journeys/grok.ts";
import { customAgentJourney } from "./journeys/custom-agent.ts";
import { terminalJourney } from "./journeys/terminal.ts";
import { profilesJourney } from "./journeys/profiles.ts";
import { extensionsJourney } from "./journeys/extensions.ts";
import { extensionHelperJourney } from "./journeys/extension-helper.ts";
import { deckJourney } from "./journeys/deck.ts";
import { agentWorkJourney } from "./journeys/agent-work.ts";
import { cloudJourney } from "./journeys/cloud.ts";

export interface Journey {
  name: string;
  scenario: string;
  run(session: AppSession): Promise<void>;
  then?: readonly Journey[];
  skip?: string;
  builtOnly?: string;
}
interface Outcome {
  failure?: string;
  screenshots: string[];
  skipped?: string[];
}

const journeys: Journey[] = [
  launchJourney,
  boundaryJourney,
  projectsJourney,
  sessionsJourney,
  pullRequestJourney,
  filesJourney,
  guideJourney,
  settingsJourney,
  frameJourney,
  workspacesJourney,
  hostileFileJourney,
  changesJourney,
  quitJourney,
  inboxJourney,
  conflictsJourney,
  missingJourney,
  claudeSettingsJourney,
  processesJourney,
  agentsFilterJourney,
  crashJourney,
  terminalJourney,
  codexJourney,
  grokJourney,
  customAgentJourney,
  profilesJourney,
  extensionsJourney,
  extensionHelperJourney,
  deckJourney,
  agentWorkJourney,
  cloudJourney,
];
const journeyTimeoutMs = 180_000;
const stepTimeoutMs = 15_000;

const usage = "run npm run journeys -- [--app <executable>] [journey ...]";

interface Plan {
  target: AppTarget;
  chosen: Journey[];
}

function parsePlan(argv: string[]): Plan {
  let target: AppTarget = { kind: "built" };
  const names: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const word = argv[index] ?? "";
    const value = argv[index + 1];
    if (word === "--app" && value !== undefined && target.kind === "built") {
      target = { kind: "packaged", executable: resolve(value) };
      index += 1;
    } else if (word.startsWith("-")) {
      throw new Error(usage);
    } else {
      names.push(word);
    }
  }
  const unknown = names.filter((name) => !journeys.some((journey) => journey.name === name));
  if (unknown.length > 0) {
    throw new Error(
      `no journey named ${unknown.join(", ")}. The journeys are ${journeys.map(({ name }) => name).join(", ")}`,
    );
  }
  const chosen =
    names.length === 0 ? journeys : journeys.filter(({ name }) => names.includes(name));
  return { target, chosen };
}

async function runJourney(journey: Journey, target: AppTarget): Promise<Outcome> {
  let session: AppSession;
  try {
    session = await launchApp({ scenario: journey.scenario, target });
  } catch (error) {
    return { failure: `the app did not launch. ${errorReason(error)}`, screenshots: [] };
  }
  const screenshots: string[] = [];
  const recorded: AppSession = {
    get page() {
      return session.page;
    },
    get pid() {
      return session.pid;
    },
    home: session.home,
    repo: session.repo,
    userHome: session.userHome,
    gitEnv: session.gitEnv,
    folder: (name) => session.folder(name),
    answerFolderDialog: (path) => session.answerFolderDialog(path),
    answerImageDialog: (path) => session.answerImageDialog(path),
    dropFolder: (path) => session.dropFolder(path),
    drag: (step, testId) => session.drag(step, testId),
    openedLinks: () => session.openedLinks(),
    copiedNames: () => session.copiedNames(),
    updateLog: () => session.updateLog(),
    answerUpdates: (answer) => session.answerUpdates(answer),
    mark: (name) => session.mark(name),
    notices: () => session.notices(),
    consoleErrors: session.consoleErrors,
    standInEvents: () => session.standInEvents(),
    relaunch: (whileClosed) => session.relaunch(whileClosed),
    quit: () => session.quit(),
    close: () => session.close(),
    async screenshot(name) {
      const path = await session.screenshot(name);
      screenshots.push(path);
      return path;
    },
  };
  session.page.setDefaultTimeout(stepTimeoutMs);
  let failure: string | undefined;
  try {
    await withTimeout(journey.run(recorded), journeyTimeoutMs, `journey ${journey.name}`);
  } catch (error) {
    failure = errorReason(error);
    if (!session.page.isClosed()) {
      await recorded.screenshot(`${journey.name}-failure`).catch(() => undefined);
    }
  }
  const { leftover } = await session.close();
  if (failure === undefined && leftover !== undefined) {
    failure = `the temp folder ${leftover} was left behind`;
  }
  return failure === undefined ? { screenshots } : { failure, screenshots };
}

async function runWithParts(journey: Journey, target: AppTarget): Promise<Outcome> {
  const screenshots: string[] = [];
  const skipped: string[] = [];
  let failure: string | undefined;
  for (const [index, part] of [journey, ...(journey.then ?? [])].entries()) {
    if (failure !== undefined) break;
    const skip = part.skip ?? (target.kind === "packaged" ? part.builtOnly : undefined);
    if (skip !== undefined) {
      skipped.push(`${part.scenario}, ${skip}`);
      continue;
    }
    const outcome = await runJourney(part, target);
    screenshots.push(...outcome.screenshots);
    if (outcome.failure !== undefined) {
      failure = index === 0 ? outcome.failure : `${part.scenario}, ${outcome.failure}`;
    }
  }
  return failure === undefined ? { screenshots, skipped } : { failure, screenshots, skipped };
}

function report(name: string, { failure, screenshots, skipped = [] }: Outcome): void {
  const verdict =
    failure === undefined ? `pass ${name}` : `fail ${name} ${failure.replaceAll("\n", "\n    ")}`;
  const lines = [
    verdict,
    ...skipped.map((reason) => `  skipped ${reason}`),
    ...screenshots.map((path) => `  ${path}`),
  ];
  process.stdout.write(`${lines.join("\n")}\n`);
}

async function main(): Promise<boolean> {
  let plan: Plan;
  try {
    plan = parsePlan(process.argv.slice(2));
    if (plan.target.kind === "built") await buildApp();
  } catch (error) {
    report("setup", { failure: errorReason(error), screenshots: [] });
    return false;
  }
  let passed = true;
  for (const journey of plan.chosen) {
    const outcome = await runWithParts(journey, plan.target);
    report(journey.name, outcome);
    if (outcome.failure !== undefined) passed = false;
  }
  return passed;
}

process.exitCode = (await main()) ? 0 : 1;
