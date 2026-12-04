import type { ProfileView } from "../../shared/bridge-contract.ts";
import { BridgeFailure, type BridgeHandlers } from "../bridge/registry.ts";
import { shownFolder } from "../projects/project-list.ts";
import type { LastSessions } from "../sessions/last-sessions.ts";
import type { ProfileStore, StoredProfile } from "./profile-store.ts";

export function profileView(
  profile: StoredProfile,
  show: (folder: string) => string = shownFolder,
): ProfileView {
  const shown = (folder: string | null) => (folder === null ? null : show(folder));
  const { claude, codex } = profile.parts;
  return {
    id: profile.id,
    name: profile.name,
    hue: profile.hue,
    parts: profile.parts,
    shown: { claude: shown(claude), codex: shown(codex) },
  };
}

export function sessionForgetter(
  last: Pick<LastSessions, "forgetProject">,
): (projectIds: readonly string[]) => Promise<void> {
  return async (projectIds) => {
    await Promise.all(projectIds.map((projectId) => last.forgetProject(projectId)));
  };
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
      const { profile, skipped, projects } = await profiles.save(draft);
      return { profile: profileView(profile), skipped, projects: [...projects] };
    },
    "profiles.remove": async ({ id }) => ({ projects: [...(await profiles.remove(id))] }),
    "profiles.choose-folder": async ({ id, tool }) => {
      const chosen = await profiles.chooseFolder(id, tool);
      return chosen === undefined
        ? { outcome: "canceled" }
        : {
            outcome: "chosen",
            profile: profileView(chosen.profile),
            projects: [...chosen.projects],
          };
    },
    "profiles.use": async ({ projectId, profileId }) => {
      await profiles.use(projectId, profileId);
      return {};
    },
  };
}
