import { join } from "node:path";
import {
  consoleVariable,
  profileTools,
  signInVariables,
  type ProfileTool,
} from "../../shared/profiles.ts";
import { environmentName } from "../platform/user-environment.ts";
import type { StoredProfile } from "./profile-store.ts";

export interface Overlay {
  readonly set: Readonly<Record<string, string>>;
  readonly remove: readonly string[];
}

export const emptyOverlay: Overlay = { set: {}, remove: [] };

export const folderVariables: Readonly<Record<ProfileTool, string>> = {
  claude: "CLAUDE_CONFIG_DIR",
  codex: "CODEX_HOME",
};

export function profileOverlay(profile: StoredProfile | undefined): Overlay {
  if (profile === undefined) return emptyOverlay;
  const set: Record<string, string> = {};
  const remove: string[] = [];
  for (const tool of profileTools) {
    const folder = profile.parts[tool];
    if (folder === null) continue;
    set[folderVariables[tool]] = folder;
    if (tool === "claude") set[consoleVariable] = join(folder, "anthropic");
    remove.push(...signInVariables[tool]);
  }
  return { set, remove };
}

export function overlayLines(
  overlay: Overlay,
  show: (folder: string) => string,
): {
  set: [string, string, string][];
  removed: string[];
} {
  return {
    set: Object.entries(overlay.set).map(([name, folder]) => [name, folder, show(folder)]),
    removed: [...overlay.remove],
  };
}

export function applyOverlay(
  env: Record<string, string>,
  overlay: Overlay,
  platform: NodeJS.Platform = process.platform,
): Record<string, string> {
  const nameOf = (key: string) => environmentName(key, platform);
  const dropped = new Set([...overlay.remove, ...Object.keys(overlay.set)].map(nameOf));
  const kept = Object.entries(env).filter(([key]) => !dropped.has(nameOf(key)));
  return { ...Object.fromEntries(kept), ...overlay.set };
}
