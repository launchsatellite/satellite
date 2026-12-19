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
const functions = {
  api: { maxDuration: 300, supportsResponseStreaming: true },
  renew: { maxDuration: 120, experimentalTriggers: [{ type: "schedule/v1beta" }] },
};

async function buildFunction(name: string, outDir: string, settings: object): Promise<void> {
  const folder = join(outDir, "functions", `${name}.func`);
  const handler = `${name}.mjs`;
  await build({
    configFile: false,
    logLevel: "warn",
    publicDir: false,
    ssr: { noExternal: true },
    build: {
      ssr: `src/web-api/${name}.ts`,
      outDir: folder,
      minify: true,
      target: "node24",
      rollupOptions: {
        output: { format: "es", entryFileNames: handler, codeSplitting: false },
      },
    },
  });
  const node = { runtime: "nodejs24.x", launcherType: "Nodejs", shouldAddHelpers: false };
  await writeFile(
    join(folder, ".vc-config.json"),
    JSON.stringify({ ...node, handler, ...settings }),
  );
}

export async function buildCloudWeb(outDir: string = cloudWebFolder): Promise<void> {
  await rm(outDir, { recursive: true, force: true });
  for (const [name, settings] of Object.entries(functions)) {
    await buildFunction(name, outDir, settings);
  }
  await mkdir(join(outDir, "static"), { recursive: true });
  await cp(join("src", "web"), join(outDir, "static"), { recursive: true });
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
