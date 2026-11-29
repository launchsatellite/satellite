import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

if (process.env["ELECTRON_SKIP_BINARY_DOWNLOAD"] === undefined) {
  const installer = fileURLToPath(import.meta.resolve("electron/install.js"));
  const { status } = spawnSync(process.execPath, [installer], { stdio: "inherit" });
  process.exitCode = status ?? 1;
}
