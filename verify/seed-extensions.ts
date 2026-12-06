import { cp, readFile, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

const extensionsRoot = join(import.meta.dirname, "extensions");
const manifestSchema = z.object({ id: z.string(), version: z.string() });

export async function seedExtensions(
  temp: string,
  home: string,
  names: readonly string[],
): Promise<void> {
  const extensions = [];
  for (const name of names) {
    const folder = join(temp, "extensions", name);
    await cp(join(extensionsRoot, name), folder, { recursive: true });
    const manifest = manifestSchema.parse(
      JSON.parse(await readFile(join(folder, "satellite-extension.json"), "utf8")),
    );
    extensions.push({
      id: manifest.id,
      source: { kind: "folder", path: await realpath(folder) },
      version: manifest.version,
      on: true,
      approved: null,
    });
  }
  await writeFile(join(home, "extensions.json"), JSON.stringify({ version: 1, extensions }));
}
