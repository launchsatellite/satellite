const { app, utilityProcess } = require("electron");
const { mkdtempSync, readFileSync, existsSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
};
const log = (...parts) => console.log("spike", process.platform, ...parts);
const folder = mkdtempSync(join(tmpdir(), "terminal-spike-"));
let count = 0;
async function run(how, kind) {
  const report = join(folder, `${(count += 1)}.json`);
  const host = utilityProcess.fork(join(__dirname, "host.cjs"), [], {
    serviceName: "spike",
    stdio: "inherit",
  });
  const seen = [];
  let code;
  host.on("message", (message) => {
    seen.push(message.kind);
  });
  const gone = new Promise((resolve) =>
    host.once("exit", (value) => {
      code = value;
      resolve();
    }),
  );
  await new Promise((resolve) => host.once("spawn", resolve));
  const hostPid = host.pid;
  host.postMessage({
    kind: "start",
    file: process.env.SPIKE_NODE,
    args: [join(__dirname, "claude.cjs"), report, kind],
    cwd: folder,
    env: { ...process.env },
  });
  for (let i = 0; i < 100 && !existsSync(report); i += 1) await wait(100);
  if (!existsSync(report)) {
    log(how, kind, "never started");
    host.kill();
    return;
  }
  await wait(1000);
  const pids = JSON.parse(readFileSync(report, "utf8"));
  if (how === "kill") host.kill();
  else if (how === "force") process.kill(hostPid, "SIGKILL");
  else if (how === "segv") process.kill(hostPid, "SIGSEGV");
  else if (how === "freeze") {
    host.postMessage({ kind: "freeze" });
    await wait(1000);
    const asked = Date.now();
    const answered = host.kill();
    await Promise.race([gone, wait(8000)]);
    log(
      "freeze",
      kind,
      "kill() returned",
      answered,
      code === undefined ? "still running after 8000ms" : `ended in ${Date.now() - asked}ms`,
    );
    if (code === undefined) process.kill(hostPid, "SIGKILL");
  } else host.postMessage({ kind: how });
  await Promise.race([gone, wait(15000)]);
  if (code === undefined) {
    log(how, kind, "host did not end", seen.join());
    host.kill();
    await Promise.race([gone, wait(5000)]);
    return;
  }
  const states = [];
  let last = 0;
  for (const at of [300, 2000, 6000]) {
    await wait(at - last);
    last = at;
    states.push(
      `${at}ms ` +
        Object.entries(pids)
          .map(([name, pid]) => `${name}=${alive(pid) ? "ALIVE" : "gone"}`)
          .join(" "),
    );
  }
  log(how, kind, `code=${code}`, "|", states.join(" | "), "| messages", seen.join() || "none");
}
process.on("unhandledRejection", (error) => {
  console.error("spike error", error);
  app.exit(1);
});
app.on("window-all-closed", () => {});
app.whenReady().then(async () => {
  if (process.platform === "darwin") app.dock.hide();
  const host = utilityProcess.fork(join(__dirname, "host.cjs"), [], {
    serviceName: "spike",
    stdio: "inherit",
  });
  await new Promise((resolve) => host.once("spawn", resolve));
  const times = [];
  for (let i = 0; i < 500; i += 1) {
    const began = performance.now();
    await new Promise((resolve) => {
      host.once("message", resolve);
      host.postMessage({ kind: "ping" });
    });
    times.push(performance.now() - began);
  }
  times.sort((a, b) => a - b);
  const metric = app.getAppMetrics().find(({ pid }) => pid === host.pid);
  log(
    "round trip ms median",
    times[250].toFixed(3),
    "p99",
    times[495].toFixed(3),
    "| host memory KB",
    JSON.stringify(metric?.memory),
  );
  host.kill();
  const ways = [
    "crash",
    "abort",
    "kill",
    "force",
    "freeze",
    ...(process.platform === "win32" ? [] : ["segv"]),
  ];
  for (const how of ways) for (const kind of ["plain", "stubborn"]) await run(how, kind);
  await wait(1000);
  log("done");
  app.exit(0);
});
