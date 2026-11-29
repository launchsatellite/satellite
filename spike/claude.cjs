const { spawn } = require("node:child_process");
const { writeFileSync } = require("node:fs");
const [report, kind] = process.argv.slice(2);
const idle = "process.on('SIGHUP',()=>{});setTimeout(()=>process.exit(0),45000)";
const same = spawn(process.execPath, ["-e", idle], { stdio: "ignore", windowsHide: true });
const own = spawn(process.execPath, ["-e", idle], {
  stdio: "ignore",
  detached: true,
  windowsHide: true,
});
if (kind === "stubborn") for (const name of ["SIGHUP", "SIGTERM"]) process.on(name, () => {});
for (const stream of [process.stdin, process.stdout]) stream.on("error", () => {});
process.stdin.resume();
if (kind === "stubborn") process.stdin.on("end", () => {});
setInterval(() => process.stdout.write("."), 200);
setTimeout(() => process.exit(0), 45000);
writeFileSync(report, JSON.stringify({ claude: process.pid, same: same.pid, own: own.pid }));
