import { join } from "node:path";
import { build, type Plugin } from "vite";

const cloudKitFolder = join("out", "cloud");

export async function buildCloudKit(outDir: string = cloudKitFolder): Promise<void> {
  await build({
    configFile: false,
    logLevel: "warn",
    publicDir: false,
    ssr: { noExternal: true },
    build: {
      ssr: "src/cloud/kit/kit.ts",
      outDir,
      emptyOutDir: true,
      minify: true,
      target: "node24",
      rollupOptions: { output: { format: "es", entryFileNames: "kit.mjs", codeSplitting: false } },
    },
  });
}

export function cloudKit(): Plugin {
  return {
    name: "satellite-cloud-kit",
    async closeBundle() {
      await buildCloudKit();
    },
  };
}
