import { join } from "node:path";
import { z } from "zod";
import { cloudPeople, cloudTeamId } from "../../shared/bridge-contract.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import { createJsonWriter, readJsonFile, type JsonReadOutcome } from "../state/json-file.ts";

export type CloudSettings = Omit<z.output<typeof cloudSettings>, "version">;
export interface CloudSettingsFile {
  load(): Promise<CloudSettings>;
  save(settings: CloudSettings): Promise<void>;
  flush(): Promise<void>;
}

const newestVersion = 1;
const cloudSettings = z.strictObject({
  version: z.literal(newestVersion),
  team: cloudTeamId.nullable(),
  people: cloudPeople.nullable(),
});
const none = { version: newestVersion, team: null, people: null } as const;
const unwritable = new Set<JsonReadOutcome["kind"]>(["not-moved", "not-read", "newer"]);

export function createCloudSettings(home: string): CloudSettingsFile {
  const file = join(home, "cloud.json");
  const writer = createJsonWriter(file);
  let loaded: ReturnType<typeof read> | undefined;
  const read = () => readJsonFile(file, cloudSettings, none, newestVersion);
  const load = () => (loaded ??= read());
  return {
    async load() {
      return (await load()).value;
    },
    async save({ team, people }) {
      const { outcome } = await load();
      if (unwritable.has(outcome.kind)) {
        throw new BridgeFailure("failed", "Satellite can't open cloud.json, so it saved nothing.");
      }
      const value = { version: newestVersion, team, people } as const;
      try {
        await writer.write(value);
      } catch (error) {
        console.error("Satellite could not write cloud.json", error);
        throw new BridgeFailure("failed", "Satellite couldn't save that choice. Try again.");
      }
      loaded = Promise.resolve({ value, outcome });
    },
    flush: () => writer.flush(),
  };
}
