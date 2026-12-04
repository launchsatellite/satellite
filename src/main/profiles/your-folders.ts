import { homedir } from "node:os";
import { join } from "node:path";
import { realpathOrUndefined } from "../platform/paths.ts";
import { environmentName, userEnvironment } from "../platform/user-environment.ts";

export interface YourFolders {
  claude: string;
  codex: string;
  claudeJson: string;
  claudeGiven: string;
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
  const chosen = {
    claude: claudeDir ?? join(home, ".claude"),
    claudeJson:
      claudeDir === undefined ? join(home, ".claude.json") : join(claudeDir, ".claude.json"),
    codex: set(read, "CODEX_HOME", platform) ?? join(home, ".codex"),
  };
  const resolved = async (path: string) => (await realpathOrUndefined(path)) ?? path;
  return {
    claude: await resolved(chosen.claude),
    codex: await resolved(chosen.codex),
    claudeJson: await resolved(chosen.claudeJson),
    claudeGiven: chosen.claude,
  };
}
