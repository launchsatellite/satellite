import { loadScenario } from "../scenario.ts";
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

async function main(): Promise<void> {
  const { scenario } = await loadScenario(process.env["SATELLITE_VERIFY_SCENARIO"] ?? "");
  if (args.includes("--version")) {
    process.stdout.write(`${scenario.codex?.version ?? ""}\n`);
    return;
  }
  appendStandInEvent({ type: "start", tool: "codex", pid: process.pid, args, cwd: process.cwd() });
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
