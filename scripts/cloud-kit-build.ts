import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "vite";

const cloudKitFolder = join("out", "cloud");

export async function buildCloudKit(outDir: string = cloudKitFolder): Promise<Buffer> {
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
      rolldownOptions: {
        output: { format: "es", entryFileNames: "kit.mjs", codeSplitting: false },
      },
    },
  });
  return readFile(join(outDir, "kit.mjs"));
}
