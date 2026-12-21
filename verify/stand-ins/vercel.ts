import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { loadScenario } from "../scenario.ts";
import { answerSandboxes, openSession } from "./vercel-sandboxes.ts";
import { appendStandInEvent } from "./stand-in-log.ts";

const { scenario } = await loadScenario(process.env["SATELLITE_VERIFY_SCENARIO"] ?? "");
const account = scenario.vercel;
if (account === undefined || "missing" in account) throw new Error("no vercel in this scenario");
const { username, teams, signedIn: startsSignedIn } = account;
const args = process.argv.slice(2);
appendStandInEvent({ type: "start", tool: "vercel", pid: process.pid, args });

const at = args.indexOf("--global-config");
const folder = at === -1 ? undefined : args[at + 1];
const [command = "", target = ""] = at === -1 ? args : args.toSpliced(at, 2);
const changed = folder === undefined ? "" : join(folder, "stand-in-changed");
const signedIn = folder !== undefined && existsSync(changed) !== startsSignedIn;
const scope = args[args.indexOf("--scope") + 1];
const me = "user-me";
const teamId = (index: number) => `team_verify${String(index)}`;

function answer(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

function setSignedIn(next: boolean): void {
  if (next === startsSignedIn) rmSync(changed, { force: true });
  else writeFileSync(changed, "");
}

function read(path: string): unknown {
  if (path === "/v2/user") return { user: { id: me, username, defaultTeamId: teamId(0) } };
  if (path === "/v2/teams") {
    return {
      teams: teams.map(({ name, slug, plan }, index) => ({
        id: teamId(index),
        name,
        slug,
        billing: { plan },
      })),
    };
  }
  const team = teams.find(
    (_team, index) => path === `/v3/teams/${teamId(index)}/members` && scope === teamId(index),
  );
  if (team === undefined) return undefined;
  const others = team.others.map((name, index) => ({
    uid: `user-${String(index)}`,
    username: name.toLowerCase(),
    name,
  }));
  return {
    members: [{ uid: me, username, name: null }, ...others],
    pagination: {},
    totalCount: others.length + 1,
  };
}

if (command === "--version") process.stdout.write(`${account.version}\n`);
else if (command === "whoami") {
  answer(signedIn ? { username } : { loggedIn: false });
  process.exitCode = signedIn ? 0 : 1;
} else if (command === "logout") setSignedIn(false);
else if (command === "deploy" && signedIn) {
  const output = join(args[args.indexOf("--cwd") + 1] ?? "", ".vercel", "output", "config.json");
  if (existsSync(output)) {
    await answerSandboxes(folder, args.at(-1)?.replace("satellite=", "") ?? "", "deploy");
  } else process.exitCode = 1;
} else if (
  command === "sandbox" &&
  target === "exec" &&
  signedIn &&
  args.at(-1)?.startsWith("bash -l") === true
) {
  process.stdout.write("Shell in the base sandbox\r\n$ ");
  process.stdin.resume();
  await new Promise((resolve) => process.stdin.once("data", resolve));
  process.exit(0);
} else if (
  command === "sandbox" &&
  target === "exec" &&
  signedIn &&
  args.at(-1)?.includes('"program":"github"') === false
) {
  openSession(folder, args[args.indexOf("--") - 1] ?? "", args.at(-1) ?? "");
  process.stdout.write("Agent in the cloud copy\r\n> ");
  process.stdin.resume();
  const cut = join(process.env["SATELLITE_HOME"] ?? "", "copy-cut");
  while (!existsSync(cut)) await delay(100);
  rmSync(cut);
  process.exit(1);
} else if (command === "sandbox" && target === "exec" && signedIn) {
  process.stdout.write("! First copy your one-time code: 4F2A-9C1B\r\n");
  process.stdout.write("Open this URL to continue: https://github.com/login/device\r\n");
  await new Promise((resolve) => process.stdin.once("data", resolve));
  writeFileSync(join(process.env["SATELLITE_HOME"] ?? "", "copy-signed-in"), "");
  process.stdout.write("Logged in as octocat\r\n");
  process.exit(0);
} else if (command === "login") {
  process.stderr.write("\n  Visit https://vercel.com/oauth/device?user_code=WXQK-7MPD\n\n");
  const confirmed = join(process.env["SATELLITE_HOME"] ?? "", "vercel-confirmed");
  while (!existsSync(confirmed)) await delay(50);
  setSignedIn(true);
} else {
  const method = args[args.indexOf("--method") + 1] ?? "GET";
  const found =
    command === "api" && signedIn
      ? (read(target) ??
        (await answerSandboxes(folder, method, target, undefined, args.includes("resume=true"))))
      : undefined;
  if (Array.isArray(found)) for (const line of found) answer(line);
  else if (found !== undefined) answer(found);
  else {
    process.stderr.write("Error: Not Found (404)\n");
    process.exitCode = 1;
  }
}
