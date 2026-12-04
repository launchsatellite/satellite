import type { ProfileView } from "../../shared/bridge-contract.ts";
import { BridgeFailure, type BridgeHandlers } from "../bridge/registry.ts";
import { samePath } from "../platform/paths.ts";
import { shownFolder, type ProjectStore } from "../projects/project-list.ts";
import type { LastSessions } from "../sessions/last-sessions.ts";
import type { AccountCleanup, ProfileStore, StoredProfile } from "./profile-store.ts";

const unforgotten =
  "Satellite couldn't clear this project's saved conversations, so it didn't finish switching. Try again.";

export function profileView(
  profile: StoredProfile,
  show: (folder: string) => string = shownFolder,
): ProfileView {
  const shown = (folder: string | null) => (folder === null ? null : show(folder));
  const { claude, codex, gh } = profile.parts;
  return {
    id: profile.id,
    name: profile.name,
    hue: profile.hue,
    parts: profile.parts,
    commits: profile.commits,
    shown: { claude: shown(claude), codex: shown(codex), gh: shown(gh) },
  };
}

export function accountCleanup({
  last,
  store,
  stopReads,
}: {
  last: Pick<LastSessions, "forgetProject">;
  store: Pick<ProjectStore, "project">;
  stopReads: (covers: (folder: string) => boolean) => Promise<unknown>;
}): AccountCleanup {
  const covering = async (projectIds: readonly string[]) => {
    const folders: string[] = [];
    for (const projectId of projectIds) {
      const found = await store.project(projectId).catch((error: unknown) => {
        if (error instanceof BridgeFailure && error.code === "not-found") return undefined;
        throw error;
      });
      if (found !== undefined) {
        folders.push(found.path, ...found.workspaces.map((workspace) => workspace.path));
      }
    }
    return (folder: string) => folders.some((own) => samePath(own, folder));
  };
  return {
    async forget(projectIds) {
      if (projectIds.length === 0) return;
      const covers = await covering(projectIds);
      const [forgot, stopped] = await Promise.allSettled([
        Promise.all(projectIds.map((projectId) => last.forgetProject(projectId))),
        stopReads(covers),
      ]);
      if (forgot.status === "rejected") {
        console.error("Satellite could not forget a project's saved sessions", forgot.reason);
        throw new BridgeFailure("failed", unforgotten);
      }
      if (stopped.status === "rejected") throw stopped.reason;
    },
    async stopReads(projectIds) {
      if (projectIds.length === 0) return;
      await stopReads(await covering(projectIds));
    },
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
