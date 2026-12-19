import { readFileSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";
import { z } from "zod";
import { cloudKit } from "./scripts/cloud-kit-build.ts";
import { cloudWeb } from "./scripts/cloud-web-build.ts";
import { extensionView } from "./scripts/extension-view-build.ts";
import { thirdPartyLicenses, thirdPartyLicensesFile } from "./scripts/third-party-licenses.ts";
import { assetInlineLimit } from "./src/shared/asset-inline-limit.ts";
import { contentSecurityPolicy } from "./src/shared/content-security-policy.ts";

const { version } = z
  .object({ version: z.string().min(1).max(40) })
  .parse(JSON.parse(readFileSync(new URL("package.json", import.meta.url), "utf8")));

const licences = thirdPartyLicenses();

export default defineConfig({
  main: {
    plugins: [extensionView(), cloudKit(), cloudWeb()],
    build: {
      rollupOptions: {
        input: {
          main: "src/main/main.ts",
          "terminal-process": "src/main/platform/terminal-process.ts",
          "watcher-process": "src/main/watch/watcher-process.ts",
        },
      },
    },
  },
  preload: {
    build: {
      externalizeDeps: false,
      rollupOptions: { output: { format: "cjs", entryFileNames: "[name].cjs" } },
    },
  },
  renderer: {
    define: { satelliteVersion: JSON.stringify(version) },
    plugins: [react(), tailwindcss(), licences.page],
    worker: { format: "es", plugins: () => [licences.worker] },
    build: {
      minify: true,
      assetsInlineLimit: assetInlineLimit,
      license: { fileName: thirdPartyLicensesFile },
    },
    server: { headers: { "Content-Security-Policy": contentSecurityPolicy("development") } },
  },
});
