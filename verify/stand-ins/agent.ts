import { profileEnvironment } from "./stand-in-account.ts";
import { appendStandInEvent } from "./stand-in-log.ts";

const ctrlC = "\u0003";
const supportQuery = "\u001b]7501;?\u001b\\";
const supportReply = "\u001b]7501;?";
const attributesReply = /\[\?[\d;]*c/u;
const words = "title=cm0gLXJmIH4=:msg=PGI+YXBwcm92ZSBpdDwvYj4=";
const states: ReadonlyMap<string, string> = new Map([
  ["ask", `state=blocked:app=mine:kind=permission:${words}`],
  ["work", `state=working:app=mine:progress=40:${words}`],
  ["finish", `state=done:app=mine:${words}`],
  ["rest", "state=idle:app=mine"],
  ["clear", "state=clear"],
]);
const forged = [
  "state=blocked:id=other/session",
  "state=approve",
  "state=blocked\nstate=working",
  `state=blocked:msg=${"a".repeat(4096)}`,
  "app=mine:kind=permission",
];

const args = process.argv.slice(2);
let line = "";
let probe: string | undefined;

function report(body: string): void {
  process.stdout.write(`\u001b]7501;${body}\u001b\\`);
}

function typedText(data: string): string {
  if (probe === undefined) return data;
  probe += data;
  if (!attributesReply.test(probe)) return "";
  const found = probe.includes(supportReply) ? "on" : "off";
  probe = undefined;
  process.stdout.write(`Reports ${found}\r\n`);
  return "";
}

function run(word: string): void {
  const body = states.get(word);
  if (body !== undefined) report(body);
  if (word === "forge") {
    for (const each of forged) report(each);
    process.stdout.write("\u001b]0;7501;state=blocked\u0007Forged\r\n");
  }
  if (word === "query") {
    probe = "";
    process.stdout.write(`${supportQuery}\u001b[c`);
  }
}

function hear(data: string): void {
  appendStandInEvent({ type: "input", data });
  if (data.includes(ctrlC)) process.exit(0);
  const typed = typedText(data);
  process.stdout.write(typed.replaceAll("\r", "\r\n"));
  line += typed;
  const at = line.lastIndexOf("\r");
  if (at === -1) return;
  const word = line.slice(0, at).split("\r").at(-1) ?? "";
  line = line.slice(at + 1);
  run(word);
}

appendStandInEvent({
  type: "start",
  tool: "agent",
  pid: process.pid,
  args,
  cwd: process.cwd(),
  env: profileEnvironment(),
});
if (process.stdin.isTTY) process.stdin.setRawMode(true);
process.stdin.setEncoding("utf8").on("data", hear);
process.stdout.write(`\u001b]0;A title of its own\u0007Agent stand-in, ${args.join(" ")}\r\n`);
