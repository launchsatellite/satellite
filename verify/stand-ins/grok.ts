import { loadScenario } from "../scenario.ts";
import { appendStandInEvent } from "./stand-in-log.ts";

const ctrlC = "\u0003";
const supportQuery = "\u001b]7501;?\u001b\\";
const escape = "\u001b";
const attributesReply = /\[\?[\d;]*c/u;
const states: ReadonlyMap<string, string> = new Map([
  ["ask", "state=blocked:app=grok:kind=permission"],
  ["work", "state=working:app=grok"],
  ["finish", "state=done:app=grok"],
]);

const args = process.argv.slice(2);
let line = "";
let probe = "";
let support: "asking" | "on" | "off" = "asking";
let waiting: string | undefined;
let spin = 0;

function typedText(data: string): string {
  let typed = "";
  for (let at = 0; at < data.length; at += 1) {
    if (data[at] !== escape) {
      typed += data[at] ?? "";
      continue;
    }
    const kind = data[at + 1];
    at += 1;
    if (kind === "]") {
      while (at + 1 < data.length && data[at + 1] !== "\u0007" && data[at + 1] !== escape) at += 1;
      at += data[at + 1] === escape ? 2 : 1;
    } else if (kind === "[") {
      while (at + 1 < data.length && !/[A-Za-z~]/u.test(data[at + 1] ?? "")) at += 1;
      at += 1;
    } else if (kind === "O") at += 1;
  }
  return typed;
}

function title(text: string): void {
  process.stdout.write(`\u001b]0;${text}\u0007`);
}

function report(body: string): void {
  title(`${"⠋⠙⠹"[spin++ % 3] ?? ""} Working - grok`);
  if (support !== "on") return;
  process.stdout.write(`\u001b]7501;state=working:id=sub/one\u001b\\\u001b]7501;${body}\u001b\\`);
}

function settle(found: "on" | "off"): void {
  support = found;
  process.stdout.write(`Reports ${found}\r\n`);
  if (waiting !== undefined) report(waiting);
  waiting = undefined;
}

function hear(data: string): void {
  appendStandInEvent({ type: "input", data });
  if (data.includes(ctrlC)) {
    if (support === "on") process.stdout.write("\u001b]7501;state=clear\u001b\\");
    process.exit(0);
  }
  if (support === "asking") {
    probe += data;
    if (probe.includes(`${escape}]7501;?`)) settle("on");
    else if (attributesReply.test(probe)) settle("off");
  }
  const typed = typedText(data);
  process.stdout.write(typed.replaceAll("\r", "\r\n"));
  line += typed;
  const at = line.lastIndexOf("\r");
  if (at === -1) return;
  const body = states.get(line.slice(0, at).split("\r").at(-1) ?? "");
  line = line.slice(at + 1);
  if (body !== undefined) report(body);
}

async function main(): Promise<void> {
  const { scenario } = await loadScenario(process.env["SATELLITE_VERIFY_SCENARIO"] ?? "");
  if (args.includes("--version")) {
    process.stdout.write(`${scenario.grok?.version ?? ""}\n`);
    return;
  }
  appendStandInEvent({ type: "start", tool: "grok", pid: process.pid, args, cwd: process.cwd() });
  if (process.stdin.isTTY) process.stdin.setRawMode(true);
  process.stdin.setEncoding("utf8").on("data", hear);
  title("grok");
  process.stdout.write(`Grok Build stand-in\r\n${supportQuery}\u001b[c`);
  const end = args.indexOf("--");
  const message = end === -1 ? undefined : args[end + 1];
  if (message === undefined) return;
  process.stdout.write(`> ${message}\r\n`);
  waiting = "state=working:app=grok";
}

await main();
