import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { realpathSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const app = resolve(process.argv[2] ?? "");
const realSpawn = childProcess.spawn;
const started = [];
childProcess.spawn = (...args) => {
  const child = realSpawn(...args);
  started.push({ child, file: args[0] });
  return child;
};
syncBuiltinESMExports();

const load = (path) => import(pathToFileURL(resolve(path)).href);
const { launchApp } = await load("verify/driver.ts");
const { startClaude } = await load("verify/journeys/conditions.ts");
const { readProcessTable } = await load("src/main/platform/process-table.ts");

async function table() {
  const rows = await readProcessTable();
  assert.ok(rows.length > 0, "the process table couldn't be read");
  return new Map(rows.map((row) => [row.pid, row]));
}

const session = await launchApp({
  scenario: "crash",
  target: { kind: "packaged", executable: app },
});
try {
  const launched = started.find(({ child }) => child.pid === session.pid);
  assert.ok(launched !== undefined, "no child handle of this script matches the app");
  const { child, file } = launched;
  assert.equal(resolve(file), app, "the handle started something other than the app");

  await session.page.getByTestId("workspace-repo-alpha").click();
  const pid = await startClaude(session, 1);
  const start = (await session.standInEvents()).find((e) => e.type === "start" && e.pid === pid);
  const before = await table();
  const satellite = before.get(child.pid);
  const terminal = before.get(start.parent);
  const standIn = before.get(pid);
  assert.ok(satellite && terminal && standIn, "a process is missing from the table");
  assert.equal(satellite.parent, process.pid, "this script isn't the app's parent");
  assert.equal(standIn.parent, terminal.pid, "the stand-in isn't in the terminal process");
  assert.notEqual(terminal.pid, satellite.pid, "Satellite itself runs the terminals");
  assert.match(satellite.name, /^satellite/i, "the handle is a launcher, not Satellite");
  if (process.platform === "linux") {
    const program = realpathSync(`/proc/${child.pid}/exe`);
    assert.equal(program, realpathSync(app), "the handle is a launcher, not Satellite");
  }
  let above = terminal;
  for (let step = 0; step < 10 && above !== undefined && above.pid !== child.pid; step += 1) {
    above = before.get(above.parent);
  }
  assert.equal(above?.pid, child.pid, "the terminal process isn't under the handle's process");

  const exited = new Promise((done) => child.once("exit", done));
  assert.ok(child.kill("SIGKILL"), "the app's handle couldn't end it");
  await exited;
  const at = performance.now();
  const left = async () => {
    const now = await table();
    return [terminal, standIn].filter((was) => {
      const row = now.get(was.pid);
      return row !== undefined && row.identity === was.identity && !row.defunct;
    });
  };
  let still = await left();
  while (still.length > 0 && performance.now() - at < 15_000) {
    await delay(200);
    still = await left();
  }
  console.log("forced end", {
    afterMs: Math.round(performance.now() - at),
    terminalLeft: still.includes(terminal),
    standInLeft: still.includes(standIn),
  });
  assert.deepEqual(still.map(({ name }) => name), [], "something outlived the forced end");
} finally {
  console.log("closed", await session.close());
}
process.exit(0);
