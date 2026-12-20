import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { baseId, deckId } from "../../src/cloud/cloud-copy.ts";

export type WebScenario = z.output<typeof webScenarioSchema>;

const scenarioName = /^web-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const webScenarioSchema = z.strictObject({
  description: z.string(),
  guarded: z.boolean(),
  signedIn: z.boolean().default(true),
  copies: z.array(
    z.strictObject({
      id: z.union([z.uuid(), z.literal(deckId), z.literal(baseId)]),
      repository: z.string().optional(),
      agents: z.string().optional(),
      settings: z.string(),
      status: z.string(),
      vcpus: z.number(),
      unpushed: z.string(),
    }),
  ),
});

export async function loadWebScenario(name: string): Promise<WebScenario> {
  if (!scenarioName.test(name)) throw new Error(`${name} is no name for a web scenario`);
  const file = join(import.meta.dirname, "scenarios", `${name}.json`);
  return webScenarioSchema.parse(JSON.parse(await readFile(file, "utf8")));
}
