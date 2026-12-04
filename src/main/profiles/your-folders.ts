import { homedir } from "node:os";
import { pathsOf, realpathOrUndefined } from "../platform/paths.ts";
import { userEnvironment } from "../platform/user-environment.ts";

export interface YourFolders {
  claude: string;
  codex: string;
  gh: string;
  claudeJson: string;
  claudeGiven: string;
}

function set(env: Record<string, string | undefined>, name: string): string | undefined {
  const value = env[name];
  return value === undefined || value === "" ? undefined : value;
}

export async function yourFolders(
  env?: Record<string, string | undefined>,
  home: string = homedir(),
  platform: NodeJS.Platform = process.platform,
): Promise<YourFolders> {
  const read = env ?? (await userEnvironment());
  const paths = pathsOf(platform);
  const join = (...parts: string[]) => paths.join(...parts);
  const claudeDir = set(read, "CLAUDE_CONFIG_DIR");
  const xdg = set(read, "XDG_CONFIG_HOME");
  const appData = set(read, "APPDATA");
  const winGh = join(appData ?? join(home, "AppData", "Roaming"), "GitHub CLI");
  const systemGh = platform === "win32" ? winGh : join(home, ".config", "gh");
  const chosen = {
    claude: claudeDir ?? join(home, ".claude"),
    claudeJson:
      claudeDir === undefined ? join(home, ".claude.json") : join(claudeDir, ".claude.json"),
    codex: set(read, "CODEX_HOME") ?? join(home, ".codex"),
    gh: set(read, "GH_CONFIG_DIR") ?? (xdg === undefined ? systemGh : join(xdg, "gh")),
  };
  const resolved = async (path: string) => (await realpathOrUndefined(path)) ?? path;
  return {
    claude: await resolved(chosen.claude),
    codex: await resolved(chosen.codex),
    gh: await resolved(chosen.gh),
    claudeJson: await resolved(chosen.claudeJson),
    claudeGiven: chosen.claude,
  };
}
