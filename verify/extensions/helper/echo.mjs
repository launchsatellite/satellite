import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

const data = process.env.SATELLITE_EXTENSION_DATA;
const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
writeFileSync(join(data, "pids.json"), JSON.stringify([process.pid, child.pid]));

function say(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

let project = "none";

createInterface({ input: process.stdin }).on("line", (line) => {
  const { kind, context, message } = JSON.parse(line);
  if (kind === "context") project = context.project?.name ?? "none";
  else if (message.crash === true) {
    child.kill();
    process.exit(1);
  } else say({ echo: message.say, project });
});
process.stdin.on("end", () => {
  child.kill();
  process.exit(0);
});
