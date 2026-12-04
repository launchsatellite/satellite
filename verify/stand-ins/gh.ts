import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { callOf } from "./gh-call.ts";
import { loadScenario, type Scenario } from "../scenario.ts";
import {
  profileEnvironment,
  signInStandIn,
  standInAccount,
  standInAccountFile,
} from "./stand-in-account.ts";
import { appendStandInEvent } from "./stand-in-log.ts";

type GhEntry = Scenario["gh"][number];
type CallEntry = Extract<GhEntry, { call: unknown }>;

const { scenario } = await loadScenario(process.env["SATELLITE_VERIFY_SCENARIO"] ?? "");
const args = process.argv.slice(2);
const call = callOf(args);
appendStandInEvent({
  type: "start",
  tool: "gh",
  pid: process.pid,
  args,
  cwd: process.cwd(),
  call,
  env: profileEnvironment(),
});

function isCallEntry(entry: GhEntry): entry is CallEntry {
  return "call" in entry;
}

function marked(name: string): boolean {
  return existsSync(join(process.env["SATELLITE_HOME"] ?? "", name));
}

function exactAnswer(): GhEntry | undefined {
  return scenario.gh.find(
    (candidate) =>
      "args" in candidate &&
      candidate.args.length === args.length &&
      candidate.args.every((arg, index) => arg === args[index]),
  );
}

function askedNumber(): number | undefined {
  return call === "pull-request" && args[2] !== "--json" ? Number(args[2]) : undefined;
}

function branchOfFolder(): string {
  try {
    return execFileSync("git", ["branch", "--show-current"], { encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

function callAnswer(): CallEntry | undefined {
  const asked = scenario.gh
    .filter(isCallEntry)
    .filter((entry) => entry.call === call && entry.number === askedNumber());
  const branch = asked.some((entry) => entry.branch !== undefined) ? branchOfFolder() : "";
  const onBranch = asked.filter((entry) => entry.branch === branch);
  const entries =
    onBranch.length > 0 ? onBranch : asked.filter((entry) => entry.branch === undefined);
  const reached = entries.filter((entry) => entry.after !== undefined && marked(entry.after));
  return reached.at(-1) ?? entries.find((entry) => entry.after === undefined);
}

function noAnswer(): { stdout: string; stderr: string; exitCode: number } {
  const stderr = call === "pull-request" ? 'no pull requests found for branch "stand-in"\n' : "";
  return { stdout: "", stderr, exitCode: 1 };
}

function pushedHead(): string {
  for (const ref of [`refs/remotes/origin/${branchOfFolder()}`, "HEAD"]) {
    try {
      const found = ["rev-parse", "--verify", "--quiet", ref];
      return execFileSync("git", found, { encoding: "utf8" }).trim();
    } catch {
      continue;
    }
  }
  return "";
}

function printed(answer: GhEntry): { stdout: string; stderr: string; exitCode: number } {
  const json = isCallEntry(answer) ? answer.json : undefined;
  return {
    stdout:
      json === undefined
        ? (answer.stdout ?? "")
        : JSON.stringify(json).replaceAll("@head", pushedHead()),
    stderr: answer.stderr ?? "",
    exitCode: answer.exitCode ?? 0,
  };
}

function ownAccount(): { stdout: string; stderr: string; exitCode: number } | undefined {
  const folder = process.env["GH_CONFIG_DIR"];
  if (args[0] !== "auth" || args[1] !== "status") return undefined;
  const yours = folder === undefined || folder === "";
  if (yours && !existsSync(join(homedir(), ".config", "gh", standInAccountFile))) return undefined;
  const login = yours
    ? standInAccount("GH_CONFIG_DIR", ".config", "gh")?.["login"]
    : standInAccount("GH_CONFIG_DIR")?.["login"];
  return login === undefined
    ? {
        stdout: "",
        stderr: "You are not logged into any GitHub hosts. To log in, run: gh auth login\n",
        exitCode: 1,
      }
    : {
        stdout: `github.com\n  ✓ Logged in to github.com account ${login} (keyring)\n  - Active account: true\n`,
        stderr: "",
        exitCode: 0,
      };
}

function provingLogin(): boolean {
  const folder = process.env["GH_CONFIG_DIR"];
  return folder !== undefined && folder !== "" && args.join(" ") === "api user --jq .login";
}

const own = ownAccount();
const found = exactAnswer() ?? (call === null ? undefined : callAnswer());
if (args[0] === "auth" && args[1] === "login") {
  const folder = process.env["GH_CONFIG_DIR"];
  if (folder !== undefined && folder !== "") {
    writeFileSync(
      join(folder, "hosts.yml"),
      "github.com:\n    git_protocol: https\n    user: octo-work\n",
    );
  }
  signInStandIn({ login: "octo-work" }, "GH_CONFIG_DIR", ".config", "gh");
} else if (provingLogin()) {
  const login = standInAccount("GH_CONFIG_DIR")?.["login"];
  if (login === undefined) process.exitCode = 1;
  else process.stdout.write(`${login}\n`);
} else if (args[0] === "auth" && args[1] === "token") {
  const user = args[args.indexOf("--user") + 1];
  const login = standInAccount("GH_CONFIG_DIR", ".config", "gh")?.["login"];
  process.exitCode = user !== undefined && user === login ? 0 : 1;
} else if (own !== undefined) {
  process.stdout.write(own.stdout);
  process.stderr.write(own.stderr);
  process.exitCode = own.exitCode;
} else if (found === undefined && call === null && ["pr", "api", "run"].includes(args[0] ?? "")) {
  process.stderr.write("stand-in gh got arguments Satellite must never send\n");
  process.exitCode = 97;
} else if (found === undefined && call === null) {
  process.stderr.write(`stand-in gh has no answer for ${args.join(" ")}\n`);
  process.exitCode = 1;
} else {
  const { stdout, stderr, exitCode } = found === undefined ? noAnswer() : printed(found);
  process.stdout.write(stdout);
  process.stderr.write(stderr);
  process.exitCode = exitCode;
}
