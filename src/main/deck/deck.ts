import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { deckId, isDeck } from "../../shared/deck.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import type { BridgeHandlers } from "../bridge/registry.ts";
import { revealInFolder } from "../platform/browser.ts";
import { errorCode } from "../platform/file-system.ts";
import { shownFolder, type ProjectStore } from "../projects/project-list.ts";
import type { ProfileStore } from "../profiles/profile-store.ts";
import type { StoredProject } from "../projects/projects-file.ts";
import { isPlainFolder, makePlainFolder } from "../workspaces/worktree-folders.ts";

export const deckRefusal = "Satellite couldn't make the Deck's folder.";
const linkedRefusal = "The Deck's folder isn't a plain folder, so Satellite won't use it.";

export function deckFolder(home: string): string {
  return join(home, "deck");
}

export function deckProject(home: string): StoredProject {
  return { id: deckId, path: deckFolder(home), workspaces: [] };
}

export async function prepareDeck(home: string): Promise<string> {
  const folder = deckFolder(home);
  const plain = await makePlainFolder(folder).catch(() => false);
  if (!plain) throw new BridgeFailure("failed", deckRefusal);
  return folder;
}

async function isLinkFree(path: string): Promise<boolean> {
  try {
    await lstat(path);
  } catch (error) {
    return errorCode(error) === "ENOENT";
  }
  return isPlainFolder(path);
}

export function withDeck(store: ProjectStore, home: string): ProjectStore {
  return {
    list: () => store.list(),
    project: async (projectId) => {
      if (!isDeck(projectId)) return store.project(projectId);
      if (!(await isLinkFree(deckFolder(home))))
        throw new BridgeFailure("not-found", linkedRefusal);
      return deckProject(home);
    },
    available: (project) =>
      isDeck(project.id) ? isPlainFolder(deckFolder(home)) : store.available(project),
    addWorkspace: (projectId, workspace) => store.addWorkspace(projectId, workspace),
    writable: () => store.writable(),
    removeWorkspace: (projectId, workspaceId) => store.removeWorkspace(projectId, workspaceId),
    busy: store.busy,
    creating: store.creating,
    removing: store.removing,
  };
}

export function onYourSetup(
  profiles: Pick<ProfileStore, "profile" | "profileOf">,
): Pick<ProfileStore, "profile" | "profileOf"> {
  return {
    profile: (id) => profiles.profile(id),
    profileOf: (projectId) =>
      isDeck(projectId) ? Promise.resolve(undefined) : profiles.profileOf(projectId),
  };
}

export function deckHandlers(
  home: string,
  onReady: () => void,
): Pick<BridgeHandlers, "deck.prepare" | "deck.reveal"> {
  return {
    "deck.prepare": async () => {
      const folder = await prepareDeck(home);
      onReady();
      return { folder: shownFolder(folder) };
    },
    "deck.reveal": async () => {
      await revealInFolder(await prepareDeck(home));
      return {};
    },
  };
}
