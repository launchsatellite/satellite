import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { build, type Plugin } from "vite";

const cloudWebFolder = join("out", "web");
const headers = {
  "Cache-Control": "no-store",
  "Content-Security-Policy":
    "default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
const config = {
  version: 3,
  routes: [{ src: "/(.*)", headers, continue: true }, { handle: "filesystem" }],
  schedules: { renew: { schedule: "*/15 * * * *", function: "renew" } },
};
const renewFunction = {
  runtime: "nodejs24.x",
  handler: "renew.mjs",
  launcherType: "Nodejs",
  shouldAddHelpers: false,
  maxDuration: 120,
  experimentalTriggers: [{ type: "schedule/v1beta" }],
};

export async function buildCloudWeb(outDir: string = cloudWebFolder): Promise<void> {
  const renew = join(outDir, "functions", "renew.func");
  await rm(outDir, { recursive: true, force: true });
  await build({
    configFile: false,
    logLevel: "warn",
    publicDir: false,
    ssr: { noExternal: true },
    build: {
      ssr: "src/web-api/renew.ts",
      outDir: renew,
      minify: true,
      target: "node24",
      rollupOptions: {
        output: { format: "es", entryFileNames: "renew.mjs", codeSplitting: false },
      },
    },
  });
  await mkdir(join(outDir, "static"), { recursive: true });
  await cp(join("src", "web"), join(outDir, "static"), { recursive: true });
  await writeFile(join(renew, ".vc-config.json"), JSON.stringify(renewFunction));
  await writeFile(join(outDir, "config.json"), JSON.stringify(config));
}

export function cloudWeb(): Plugin {
  return {
    name: "satellite-cloud-web",
    async closeBundle() {
      await buildCloudWeb();
    },
  };
}
