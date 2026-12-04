import { profileEnvironment } from "./stand-in-account.ts";
import { appendStandInEvent } from "./stand-in-log.ts";

const ctrlC = "\u0003";
const args = process.argv.slice(2);

appendStandInEvent({
  type: "start",
  tool: "agent",
  pid: process.pid,
  args,
  cwd: process.cwd(),
  env: profileEnvironment(),
});
if (process.stdin.isTTY) process.stdin.setRawMode(true);
process.stdin.setEncoding("utf8").on("data", (data: string) => {
  if (data.includes(ctrlC)) process.exit(0);
  process.stdout.write(data);
});
process.stdout.write(
  "\u001b]0;A title of its own\u0007\u001b]7501;state=blocked:app=codex\u001b\\",
);
process.stdout.write(`Agent stand-in, ${args.join(" ")}\r\n`);
