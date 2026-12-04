import {
  commitVariables,
  profileTools,
  signInVariables,
  type ProfileTool,
} from "../../shared/profiles.ts";
import type { StoredProfile } from "./profile-store.ts";

export interface Overlay {
  readonly set: Readonly<Record<string, string>>;
  readonly remove: readonly string[];
  readonly gitConfig: readonly (readonly [string, string])[];
}

export const emptyOverlay: Overlay = { set: {}, remove: [], gitConfig: [] };

export const folderVariables: Readonly<Record<ProfileTool, string>> = {
  claude: "CLAUDE_CONFIG_DIR",
  codex: "CODEX_HOME",
  gh: "GH_CONFIG_DIR",
};
const githubHelper = "credential.https://github.com.helper";
const countVariable = "GIT_CONFIG_COUNT";
const configVariable = /^GIT_CONFIG_(?:KEY|VALUE)_\d+$/;
const wholeNumber = /^\d+$/;

function shellQuoted(path: string): string {
  return `"${path.replace(/["\\$`]/g, (character) => `\\${character}`)}"`;
}

export function profileOverlay(
  profile: StoredProfile | undefined,
  gh: string | undefined,
): Overlay {
  if (profile === undefined) return emptyOverlay;
  const set: Record<string, string> = {};
  const remove: string[] = [];
  const gitConfig: [string, string][] = [];
  for (const tool of profileTools) {
    const folder = profile.parts[tool];
    if (folder === null) continue;
    set[folderVariables[tool]] = folder;
    remove.push(...signInVariables[tool]);
  }
  if (profile.parts.gh !== null) {
    gitConfig.push([githubHelper, ""]);
    if (gh !== undefined) gitConfig.push([githubHelper, `!${shellQuoted(gh)} auth git-credential`]);
  }
  if (profile.commits !== null) {
    gitConfig.push(["user.name", profile.commits.name], ["user.email", profile.commits.email]);
    remove.push(...commitVariables);
  }
  return { set, remove, gitConfig };
}

export function overlayLines(
  overlay: Overlay,
  show: (folder: string) => string,
): {
  set: [string, string, string][];
  removed: string[];
} {
  return {
    set: [
      ...Object.entries(overlay.set).map(([name, folder]): [string, string, string] => [
        name,
        folder,
        show(folder),
      ]),
      ...overlay.gitConfig.map(([key, value]): [string, string, string] => [
        `git config ${key}`,
        value,
        value,
      ]),
    ],
    removed: [...overlay.remove],
  };
}

export function applyOverlay(
  env: Record<string, string>,
  overlay: Overlay,
  platform: NodeJS.Platform = process.platform,
): Record<string, string> {
  const nameOf = (key: string) => (platform === "win32" ? key.toUpperCase() : key);
  const countKey = Object.keys(env).find((key) => nameOf(key) === countVariable);
  const counted = countKey === undefined ? "" : (env[countKey] ?? "");
  const first =
    wholeNumber.test(counted) && Number.isSafeInteger(Number(counted)) ? Number(counted) : 0;
  const added: Record<string, string> = { ...overlay.set };
  if (overlay.gitConfig.length > 0) {
    added[countVariable] = String(first + overlay.gitConfig.length);
    overlay.gitConfig.forEach(([key, value], index) => {
      added[`GIT_CONFIG_KEY_${String(first + index)}`] = key;
      added[`GIT_CONFIG_VALUE_${String(first + index)}`] = value;
    });
  }
  const clearsStrays = overlay.gitConfig.length > 0 && first === 0;
  const dropped = new Set([...overlay.remove, ...Object.keys(added)].map(nameOf));
  const kept = Object.entries(env).filter(([key]) => {
    const name = nameOf(key);
    return !dropped.has(name) && !(clearsStrays && configVariable.test(name));
  });
  return { ...Object.fromEntries(kept), ...added };
}
