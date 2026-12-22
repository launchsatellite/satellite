import { homedir } from "node:os";
import { join } from "node:path";
import { consoleVariable } from "../../shared/profiles.ts";
import { realpathOrUndefined } from "../platform/paths.ts";
import { environmentName, userEnvironment } from "../platform/user-environment.ts";

export interface YourFolders {
  claude: string;
  codex: string;
  claudeJson: string;
  claudeGiven: string;
  console: string;
}

function set(
  env: Record<string, string | undefined>,
  name: string,
  platform: NodeJS.Platform,
): string | undefined {
  const value = Object.entries(env).find(([key]) => environmentName(key, platform) === name)?.[1];
  return value === undefined || value === "" ? undefined : value;
}

export async function yourFolders(
  env?: Record<string, string | undefined>,
  home: string = homedir(),
  platform: NodeJS.Platform = process.platform,
): Promise<YourFolders> {
  const read = env ?? (await userEnvironment());
  const claudeDir = set(read, "CLAUDE_CONFIG_DIR", platform);
  const configHome =
    platform === "win32"
      ? join(set(read, "APPDATA", platform) ?? join(home, "AppData", "Roaming"), "Anthropic")
      : join(set(read, "XDG_CONFIG_HOME", platform) ?? join(home, ".config"), "anthropic");
  const chosen = {
    claude: claudeDir ?? join(home, ".claude"),
    claudeJson:
      claudeDir === undefined ? join(home, ".claude.json") : join(claudeDir, ".claude.json"),
    codex: set(read, "CODEX_HOME", platform) ?? join(home, ".codex"),
    console: set(read, consoleVariable, platform) ?? configHome,
  };
  const resolved = async (path: string) => (await realpathOrUndefined(path)) ?? path;
  return {
    claude: await resolved(chosen.claude),
    codex: await resolved(chosen.codex),
    claudeJson: await resolved(chosen.claudeJson),
    claudeGiven: chosen.claude,
    console: await resolved(chosen.console),
  };
}
