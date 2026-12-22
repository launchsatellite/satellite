import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { signInVariables } from "../../src/shared/profiles.ts";
import { chooseOption, type AppSession } from "../driver.ts";
import type { Journey } from "../journeys.ts";
import type { StandInEvent } from "../stand-ins/stand-in-log.ts";
import { terminalText } from "../terminal-screen.ts";
import {
  gone,
  promptTimeoutMs,
  stateIs,
  terminalFocused,
  visible,
  waitUntil,
} from "./conditions.ts";

type Start = Extract<StandInEvent, { type: "start" }>;

const agentScript = join(import.meta.dirname, "..", "stand-ins", "agent.ts");
const agentCommand = `"${process.execPath}" "${agentScript}"`;
const printSetup =
  process.platform === "win32"
    ? 'echo "cfg:$env:CLAUDE_CONFIG_DIR" "key:$($env:ANTHROPIC_API_KEY.Length)"'
    : 'echo "cfg:$CLAUDE_CONFIG_DIR" "key:${#ANTHROPIC_API_KEY}"';
const profilesFile = z.object({
  profiles: z.array(
    z.object({
      name: z.string(),
      parts: z.object({ claude: z.string().nullable() }),
    }),
  ),
});

async function workFolder(session: AppSession): Promise<string> {
  const { profiles } = profilesFile.parse(
    JSON.parse(await readFile(join(session.home, "profiles.json"), "utf8")),
  );
  const work = profiles.find(({ name }) => name === "Work");
  if (work?.parts.claude == null) throw new Error("Work was saved without its own Claude Code");
  return work.parts.claude;
}

async function starts(session: AppSession): Promise<Start[]> {
  return (await session.standInEvents()).flatMap((event) =>
    event.type === "start" ? [event] : [],
  );
}

async function startOf(
  session: AppSession,
  matches: (start: Start) => boolean,
  from: number,
  what: string,
): Promise<Start> {
  let found: Start | undefined;
  await waitUntil(
    async () => {
      found = (await starts(session)).slice(from).find(matches);
      return found !== undefined;
    },
    promptTimeoutMs,
    `${what} never started`,
  );
  if (found === undefined) throw new Error(`${what} never started`);
  return found;
}

function assertOnWork(start: Start, claudeFolder: string): void {
  const label = `${start.tool} ${start.args.join(" ")}`;
  assert.deepEqual(
    start.env?.folders,
    {
      CLAUDE_CONFIG_DIR: claudeFolder,
      ANTHROPIC_CONFIG_DIR: join(claudeFolder, "anthropic"),
    },
    `${label} got other folders`,
  );
  const kept = start.env.signIn.filter((name) => signInVariables.claude.includes(name));
  assert.deepEqual(kept, [], `${label} kept Claude Code's sign-in variables`);
}

async function screen(session: AppSession): Promise<string> {
  return (await terminalText(session.page)).replace(/\s/gu, "");
}

async function openProjectSettings({ page }: AppSession): Promise<void> {
  await page.getByTestId("menu-project-repo").click();
  await page.getByTestId("menu-project-repo-settings").click();
  await page.getByTestId("project-settings").waitFor();
}

async function nothingBeforeAProfile(session: AppSession): Promise<void> {
  const { page } = session;
  await visible(session, "project-repo", "at launch");
  assert.equal(await page.getByTestId("mark-project-repo").count(), 0, "a mark showed early");
  await openProjectSettings(session);
  assert.equal(
    await page.getByTestId("project-profile-section").count(),
    0,
    "Project settings showed a Profile section before any profile existed",
  );
  await page.getByTestId("project-settings-back").click();
}

async function addAgentAndWork(session: AppSession): Promise<string> {
  const { page } = session;
  await page.getByTestId("sidebar-settings").click();
  await page.getByTestId("custom-agent-add").click();
  await page.getByTestId("custom-agent-name").fill("Mine");
  await page.getByTestId("custom-agent-start").fill(`${agentCommand} chat`);
  await page.getByTestId("custom-agent-save").click();
  await visible(session, "custom-agent-1", "once the agent was saved");

  await page.getByTestId("profiles-new").click();
  await page.getByTestId("profile-name").fill("Work");
  await page.getByTestId("profile-claude-own").click();
  await page.getByTestId("profile-save").click();
  await stateIs(session, "profile-claude-state", "signed-out", "in a new own folder");
  await page.getByTestId("profile-claude-sign-in").click();
  await stateIs(session, "profile-claude-state", "signed-in", "after the stand-in's login");
  const shown = await page.getByTestId("profile-claude").innerText();
  assert.match(shown, /work@example\.com/u, `the page showed ${shown}`);
  await page.getByTestId("close-sign-in").click();
  await page.getByTestId("profile-page-profiles").click();
  await page.getByTestId("settings-back").click();
  return workFolder(session);
}

async function putOnWork(session: AppSession): Promise<void> {
  await openProjectSettings(session);
  await chooseOption(session.page, "project-profile", "Work");
  await visible(session, "mark-project-repo", "once the project was on Work");
  await session.page.getByTestId("project-settings-back").click();
}

async function limitsRead(session: AppSession, share: string, when: string): Promise<void> {
  const meters = session.page.getByTestId("usage-limits");
  await waitUntil(
    async () => (await meters.count()) === 1 && (await meters.innerText()).includes(share),
    promptTimeoutMs,
    `the usage limits never read ${share} ${when}`,
  );
}

async function startEverything(session: AppSession, claudeFolder: string): Promise<void> {
  const { page } = session;
  await page.getByTestId("workspace-repo-alpha").click();
  const from = (await starts(session)).length;
  const menu = async (testId: string) => {
    await page.getByTestId("new-session-menu").click();
    await page.getByTestId(testId).click();
  };
  await page.getByTestId("start-session").click();
  const claude = await startOf(session, ({ tool }) => tool === "claude", from, "Claude Code");
  await limitsRead(session, "41%", "for Claude Code on Work");
  await menu("new-codex");
  const codex = await startOf(session, ({ tool }) => tool === "codex", from, "Codex");
  await limitsRead(session, "34%", "for Codex on your setup");
  await menu("new-custom-1");
  const agent = await startOf(session, ({ tool }) => tool === "agent", from, "the custom agent");
  await gone(session, "usage-limits", "with a custom agent in front");
  for (const start of [claude, codex, agent]) assertOnWork(start, claudeFolder);

  await menu("open-terminal");
  await visible(session, "terminal", "after Terminal in the menu");
  await terminalFocused(session);
  await waitUntil(async () => (await screen(session)) !== "", promptTimeoutMs, "no prompt");
  await page.keyboard.type(printSetup);
  await page.keyboard.press("Enter");
  const expected = `cfg:${claudeFolder}key:0`.replace(/\s/gu, "");
  await waitUntil(
    async () => (await screen(session)).includes(expected),
    promptTimeoutMs,
    "the shell never printed Work's folder with no ANTHROPIC_API_KEY",
  );
}

async function limitsInProfiles({ page }: AppSession): Promise<void> {
  await page.getByTestId("session-tab-1").click();
  await page.getByTestId("usage-limits").click();
  await page.getByTestId("profiles-1-claude-limits").waitFor();
  await page.getByTestId("profiles-yours-codex-limits").waitFor();
  await page.getByTestId("settings-back").click();
}

async function switchBack(session: AppSession): Promise<void> {
  const { page } = session;
  await openProjectSettings(session);
  const from = (await starts(session)).length;
  await chooseOption(page, "project-profile", "Your setup");
  await visible(session, "switch-profile-dialog", "with sessions open");
  await page.getByTestId("switch-profile-confirm").click();
  const claude = await startOf(session, ({ tool }) => tool === "claude", from, "Claude Code again");
  assert.deepEqual(claude.env?.folders, {}, "the restart kept a profile folder");
  for (const name of ["ANTHROPIC_API_KEY", "ANTHROPIC_PROFILE"]) {
    assert.ok(claude.env.signIn.includes(name), `your setup lost ${name}`);
  }
  await gone(session, "mark-project-repo", "once the project was on your setup");
}

export const profilesJourney: Journey = {
  name: "profiles",
  scenario: "no-profile",
  async run(session) {
    await nothingBeforeAProfile(session);
    const claudeFolder = await addAgentAndWork(session);
    await putOnWork(session);
    await startEverything(session, claudeFolder);
    await limitsInProfiles(session);
    await switchBack(session);
    assert.deepEqual(session.consoleErrors, [], "the window logged errors");
  },
};
