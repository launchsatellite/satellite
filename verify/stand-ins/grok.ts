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
let held = "";
let probe = "";
let support: "asking" | "on" | "off" = "asking";
let waiting: string | undefined;
let spin = 0;

function typedText(data: string): string {
  let typed = "";
  let at = 0;
  while (at < data.length) {
    if (data[at] !== escape) {
      typed += data[at] ?? "";
      at += 1;
      continue;
    }
    const end = sequenceEnd(data, at);
    if (end === undefined) {
      held = data.slice(at);
      return typed;
    }
    at = end;
  }
  held = "";
  return typed;
}

function sequenceEnd(data: string, start: number): number | undefined {
  const kind = data[start + 1];
  if (kind === undefined) return undefined;
  if (kind === "]") {
    for (let at = start + 2; at < data.length; at += 1) {
      if (data[at] === "\u0007") return at + 1;
      if (data[at] === escape) return at + 1 < data.length ? at + 2 : undefined;
    }
    return undefined;
  }
  if (kind === "[") {
    for (let at = start + 2; at < data.length; at += 1) {
      if (/[A-Za-z~]/u.test(data[at] ?? "")) return at + 1;
    }
    return undefined;
  }
  if (kind === "O") return start + 2 < data.length ? start + 3 : undefined;
  return start + 2;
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
  const typed = typedText(held + data);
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
