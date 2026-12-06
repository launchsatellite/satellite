import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { callOf } from "./gh-call.ts";
import { loadScenario, type Scenario } from "../scenario.ts";
import { releaseAnswer } from "./gh-release.ts";
import { appendStandInEvent } from "./stand-in-log.ts";

type GhEntry = Scenario["gh"][number];
type CallEntry = Extract<GhEntry, { call: unknown }>;

const { scenario } = await loadScenario(process.env["SATELLITE_VERIFY_SCENARIO"] ?? "");
const args = process.argv.slice(2);
const call = callOf(args);
appendStandInEvent({ type: "start", tool: "gh", pid: process.pid, args, cwd: process.cwd(), call });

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

const found = exactAnswer() ?? (call === null ? undefined : callAnswer());
const release = found === undefined ? await releaseAnswer(args) : undefined;
if (release !== undefined) {
  process.stdout.write(release.stdout);
  process.stderr.write(release.stderr);
  process.exitCode = release.exitCode;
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
