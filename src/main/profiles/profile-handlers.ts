import type { ProfileView } from "../../shared/bridge-contract.ts";
import type { BridgeHandlers } from "../bridge/registry.ts";
import { shownFolder } from "../projects/project-list.ts";
import type { ProfileStore, StoredProfile } from "./profile-store.ts";

export function profileView(
  profile: StoredProfile,
  show: (folder: string) => string = shownFolder,
): ProfileView {
  const shown = (folder: string | null) => (folder === null ? null : show(folder));
  const { claude, codex, gh } = profile.parts;
  return { ...profile, shown: { claude: shown(claude), codex: shown(codex), gh: shown(gh) } };
}

export function createProfileHandlers(
  profiles: ProfileStore,
): Pick<
  BridgeHandlers,
  "profiles.list" | "profiles.save" | "profiles.remove" | "profiles.choose-folder" | "profiles.use"
> {
  return {
    "profiles.list": async () => {
      const listed = await profiles.list();
      return { ...listed, profiles: listed.profiles.map((profile) => profileView(profile)) };
    },
    "profiles.save": async (draft) => {
      const { profile, skipped } = await profiles.save(draft);
      return { profile: profileView(profile), skipped };
    },
    "profiles.remove": async ({ id }) => {
      await profiles.remove(id);
      return {};
    },
    "profiles.choose-folder": async ({ id, tool }) => {
      const profile = await profiles.chooseFolder(id, tool);
      return profile === undefined
        ? { outcome: "canceled" }
        : { outcome: "chosen", profile: profileView(profile) };
    },
    "profiles.use": async ({ projectId, profileId }) => {
      await profiles.use(projectId, profileId);
      return {};
    },
  };
}
