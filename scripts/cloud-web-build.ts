import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { isBuiltin } from "node:module";
import { join, resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { build, type Plugin } from "vite";
import { packKit, type Kit } from "../src/cloud/kit-upload.ts";
import { webSecurityPolicy } from "../src/shared/content-security-policy.ts";
import { buildCloudKit } from "./cloud-kit-build.ts";

const cloudWebFolder = join("out", "web");
const headers = {
  "Content-Security-Policy": webSecurityPolicy(),
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), clipboard-write=(self)",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
const config = {
  version: 3,
  routes: [
    { src: "^/(.*)$", headers, continue: true },
    { src: "^/(?!assets/)(.*)$", headers: { "Cache-Control": "no-store" }, continue: true },
    { handle: "filesystem" },
    { handle: "hit" },
    {
      src: "^/assets/(.*)$",
      headers: { "Cache-Control": "private, max-age=31536000, immutable" },
      continue: true,
    },
  ],
  schedules: { renew: { schedule: "*/15 * * * *", function: "renew" } },
};
const functions = {
  api: { maxDuration: 300, supportsResponseStreaming: true },
  renew: { maxDuration: 120, experimentalTriggers: [{ type: "schedule/v1beta" }] },
};

const scriptTag = /<script\b([^>]*)>(.*?)<\/script\s*>/gis;
const builtScript = /\ssrc="\/assets\/[^"]+"/;
const anySource = /[\s/"']src\s*=/gi;
const anyScript =
  /<script\b|[\s/"']on[a-z]+\s*=|javascript:|[\s/"']srcdoc\s*=|<meta\b[^>]*http-equiv\s*=\s*["']?\s*refresh/i;

function refuseOtherScripts(file: string, html: string): void {
  const rest = html.replace(scriptTag, (tag, attributes: string, body: string) => {
    const isOwn =
      builtScript.test(attributes) &&
      attributes.match(anySource)?.length === 1 &&
      body.trim() === "";
    return isOwn ? `<built${attributes}>` : tag;
  });
  if (anyScript.test(rest))
    throw new Error(
      `The web app's ${file} holds a script that isn't one of its own files, or a refresh.`,
    );
}

function browserOnly(): Plugin {
  return {
    name: "satellite-browser-only",
    enforce: "pre",
    resolveId(source, importer) {
      if (!isBuiltin(source)) return null;
      return this.error(`The web app's page can't import ${source}, asked by ${String(importer)}`);
    },
  };
}

async function buildPage(outDir: string, version: string): Promise<void> {
  await build({
    configFile: false,
    logLevel: "warn",
    root: join("src", "web"),
    plugins: [browserOnly(), react(), tailwindcss()],
    define: { satelliteVersion: JSON.stringify(version) },
    build: {
      outDir: resolve(outDir),
      emptyOutDir: true,
      minify: true,
      assetsInlineLimit: (file) => file.endsWith(".svg"),
      modulePreload: { polyfill: false },
    },
  });
  for (const file of await readdir(outDir, { recursive: true })) {
    if (file.endsWith(".html"))
      refuseOtherScripts(file, await readFile(join(outDir, file), "utf8"));
  }
}

async function buildFunction(
  name: string,
  outDir: string,
  settings: object,
  kit: Kit,
  version: string,
): Promise<void> {
  const folder = join(outDir, "functions", `${name}.func`);
  const handler = `${name}.mjs`;
  await build({
    configFile: false,
    logLevel: "warn",
    publicDir: false,
    define: { satelliteKit: JSON.stringify(kit), satelliteVersion: JSON.stringify(version) },
    ssr: { noExternal: true },
    build: {
      ssr: `src/web-api/${name}.ts`,
      outDir: folder,
      minify: true,
      target: "node24",
      rolldownOptions: {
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

export async function buildCloudWeb(
  kit: Kit,
  version: string,
  outDir: string = cloudWebFolder,
): Promise<void> {
  await rm(outDir, { recursive: true, force: true });
  for (const [name, settings] of Object.entries(functions)) {
    await buildFunction(name, outDir, settings, kit, version);
  }
  await buildPage(join(outDir, "static"), version);
  await writeFile(join(outDir, "config.json"), JSON.stringify(config));
}

export function cloudParts(version: string): Plugin {
  return {
    name: "satellite-cloud-parts",
    async closeBundle() {
      await buildCloudWeb(packKit(await buildCloudKit()), version);
    },
  };
}
