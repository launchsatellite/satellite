import { createInterface } from "node:readline";
import { z } from "zod";
import { loadScenario } from "../scenario.ts";
import {
  profileEnvironment,
  signInStandIn,
  standInAccount,
  standInCodexLimits,
} from "./stand-in-account.ts";
import { appendStandInEvent } from "./stand-in-log.ts";

const ctrlC = "\u0003";
const states: ReadonlyMap<string, string> = new Map([
  ["ask", "state=blocked:app=codex:kind=permission"],
  ["work", "state=working:app=codex"],
  ["finish", "state=done:app=codex"],
]);

const args = process.argv.slice(2);
let line = "";

function report(body: string): void {
  process.stdout.write(`\u001b]7501;${body}\u001b\\`);
}

function hear(data: string): void {
  appendStandInEvent({ type: "input", data });
  if (data.includes(ctrlC)) {
    report("state=clear");
    process.exit(0);
  }
  process.stdout.write(data.replaceAll("\r", "\r\n"));
  line += data;
  const at = line.lastIndexOf("\r");
  if (at === -1) return;
  const body = states.get(line.slice(0, at).split("\r").at(-1) ?? "");
  line = line.slice(at + 1);
  if (body !== undefined) report(body);
}

function idOf(line: string): unknown {
  try {
    return z.looseObject({ id: z.unknown() }).parse(JSON.parse(line)).id;
  } catch {
    return undefined;
  }
}

function answerAppServer(): void {
  const account = standInAccount("CODEX_HOME", ".codex");
  const lines = createInterface({ input: process.stdin });
  lines.on("line", (line) => {
    const id = idOf(line);
    if (id === 1) process.stdout.write(`${JSON.stringify({ id, result: {} })}\n`);
    if (id !== 2) return;
    const shown = account === undefined ? null : { type: "chatgpt", ...account };
    const result = line.includes("account/rateLimits/read")
      ? standInCodexLimits(account)
      : { account: shown };
    process.stdout.write(`${JSON.stringify({ id, result })}\n`);
    lines.close();
  });
}

async function main(): Promise<void> {
  const { scenario } = await loadScenario(process.env["SATELLITE_VERIFY_SCENARIO"] ?? "");
  if (args.includes("--version")) {
    process.stdout.write(`${scenario.codex?.version ?? ""}\n`);
    return;
  }
  if (args[0] === "login" && args[1] === "status") {
    const signedIn = standInAccount("CODEX_HOME", ".codex") !== undefined;
    if (signedIn) process.stdout.write("Logged in using ChatGPT\n");
    else process.stderr.write("Not logged in\n");
    process.exitCode = signedIn ? 0 : 1;
    return;
  }
  if (args[0] === "login") {
    signInStandIn({ email: "work@example.com", planType: "plus" }, "CODEX_HOME", ".codex");
    return;
  }
  if (args[0] === "app-server") {
    answerAppServer();
    return;
  }
  appendStandInEvent({
    type: "start",
    tool: "codex",
    pid: process.pid,
    args,
    cwd: process.cwd(),
    env: profileEnvironment(),
  });
  if (process.stdin.isTTY) process.stdin.setRawMode(true);
  process.stdin.setEncoding("utf8").on("data", hear);
  process.stdout.write("Codex stand-in\r\n");
  const end = args.indexOf("--");
  const message = end === -1 ? undefined : args[end + 1];
  if (end === -1 && args.at(-1) === "resume") process.stdout.write("Pick a session\r\n");
  if (message === undefined) return;
  process.stdout.write(`\u001b]0;${message}\u0007> ${message}\r\n`);
  report("state=working:app=codex");
}

await main();
