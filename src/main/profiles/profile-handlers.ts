import type { ProfileView } from "../../shared/bridge-contract.ts";
import { BridgeFailure, type BridgeHandlers } from "../bridge/registry.ts";
import { samePath } from "../platform/paths.ts";
import { shownFolder, type ProjectStore } from "../projects/project-list.ts";
import type { LastSessions } from "../sessions/last-sessions.ts";
import type { ProfileStore, StoredProfile } from "./profile-store.ts";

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

export function forgetAccounts({
  last,
  store,
  stopReads,
}: {
  last: Pick<LastSessions, "forgetProject">;
  store: Pick<ProjectStore, "project">;
  stopReads: (covers: (folder: string) => boolean) => Promise<unknown>;
}): (projectId: string) => Promise<void> {
  return async (projectId) => {
    const found = await store.project(projectId).catch((error: unknown) => {
      if (error instanceof BridgeFailure && error.code === "not-found") return undefined;
      throw error;
    });
    if (found === undefined) return;
    const { path, workspaces } = found;
    const folders = [path, ...workspaces.map((workspace) => workspace.path)];
    const [forgot, stopped] = await Promise.allSettled([
      last.forgetProject(projectId),
      stopReads((folder) => folders.some((own) => samePath(own, folder))),
    ]);
    if (forgot.status === "rejected") {
      console.error("Satellite could not forget a project's saved sessions", forgot.reason);
      throw new BridgeFailure("failed", unforgotten);
    }
    if (stopped.status === "rejected") throw stopped.reason;
  };
}

export function createProfileHandlers(
  profiles: ProfileStore,
  forget: (projectId: string) => Promise<void>,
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
      const projects = await profiles.remove(id);
      for (const projectId of projects) await forget(projectId);
      return { projects: [...projects] };
    },
    "profiles.choose-folder": async ({ id, tool }) => {
      const profile = await profiles.chooseFolder(id, tool);
      return profile === undefined
        ? { outcome: "canceled" }
        : { outcome: "chosen", profile: profileView(profile) };
    },
    "profiles.use": async ({ projectId, profileId }) => {
      await profiles.use(projectId, profileId);
      await forget(projectId);
      return {};
    },
  };
}
