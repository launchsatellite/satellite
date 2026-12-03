import type { BridgeHandlers } from "../bridge/registry.ts";
import type { ProfileStore } from "./profile-store.ts";

export function createProfileHandlers(
  profiles: ProfileStore,
): Pick<
  BridgeHandlers,
  "profiles.list" | "profiles.save" | "profiles.remove" | "profiles.choose-folder" | "profiles.use"
> {
  return {
    "profiles.list": () => profiles.list(),
    "profiles.save": async (draft) => {
      const { profile, skipped } = await profiles.save(draft);
      return { profile, skipped };
    },
    "profiles.remove": async ({ id }) => {
      await profiles.remove(id);
      return {};
    },
    "profiles.choose-folder": async ({ id, tool }) => {
      const profile = await profiles.chooseFolder(id, tool);
      return profile === undefined ? { outcome: "canceled" } : { outcome: "chosen", profile };
    },
    "profiles.use": async ({ projectId, profileId }) => {
      await profiles.use(projectId, profileId);
      return {};
    },
  };
}
