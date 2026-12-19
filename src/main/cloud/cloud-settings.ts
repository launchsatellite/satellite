import { join } from "node:path";
import { z } from "zod";
import { cloudPeople, cloudTeamId } from "../../shared/bridge-contract.ts";
import { createJsonWriter, readJsonFile } from "../state/json-file.ts";

export type CloudSettings = z.output<typeof cloudSettings>;
export interface CloudSettingsFile {
  load(): Promise<CloudSettings>;
  save(settings: CloudSettings): Promise<void>;
}

const newestVersion = 1;
const cloudSettings = z.strictObject({
  version: z.literal(newestVersion),
  team: cloudTeamId.nullable(),
  people: cloudPeople.nullable(),
});
const none: CloudSettings = { version: newestVersion, team: null, people: null };

export function createCloudSettings(home: string): CloudSettingsFile {
  const file = join(home, "cloud.json");
  const writer = createJsonWriter(file);
  let loaded: Promise<CloudSettings> | undefined;
  return {
    load() {
      loaded ??= readJsonFile(file, cloudSettings, none, newestVersion).then(({ value }) => value);
      return loaded;
    },
    async save(settings) {
      loaded = Promise.resolve(settings);
      await writer.write(settings);
    },
  };
}
