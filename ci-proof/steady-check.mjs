import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const electron = createRequire(resolve("package.json"))("electron");
const main = join(dirname(fileURLToPath(import.meta.url)), "steady-main.cjs");
const folder = mkdtempSync(join(tmpdir(), "steady-"));

function read(name) {
  const out = join(folder, name);
  const run = spawnSync(electron, [main, out], { timeout: 60_000, windowsHide: true });
  if (run.status !== 0) {
    throw new Error(`Electron run ${name} ended with ${run.status} ${run.signal} ${run.stderr}`);
  }
  return Number(readFileSync(out, "utf8"));
}

const clock = performance.now();
const first = read("first");
await delay(2000);
const second = read("second");
const passed = performance.now() - clock;
console.log("steady timer", { first, second, moved: second - first, passed });
if (!(first > 0 && second - first >= 2000 && second - first <= passed + 500)) {
  throw new Error("the steady timer didn't carry on between two Electron runs");
}
