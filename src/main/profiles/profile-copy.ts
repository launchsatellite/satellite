import {
  chmod,
  cp,
  lstat,
  readdir,
  readFile,
  readlink,
  realpath,
  unlink,
  writeFile,
} from "node:fs/promises";
import { join, relative } from "node:path";
import { isInsidePath } from "../platform/paths.ts";
import {
  commitVariables,
  profileTools,
  signInVariables,
  type ProfileTool,
} from "../../shared/profiles.ts";

export interface YourSources {
  folder: string;
  claudeJson: string | null;
  given?: string;
}

const listed: Record<ProfileTool, readonly string[]> = {
  claude: [
    "CLAUDE.md",
    "rules",
    "skills",
    "agents",
    "commands",
    "output-styles",
    "plugins",
    "keybindings.json",
  ],
  codex: ["AGENTS.md", "prompts", "skills"],
  gh: ["config.yml"],
};
const droppedSettings = [
  "apiKeyHelper",
  "forceLoginMethod",
  "forceLoginOrgUUID",
  "awsAuthRefresh",
  "awsCredentialExport",
  "gcpAuthRefresh",
];
const droppedEnv = new Set([
  ...profileTools.flatMap((tool) => signInVariables[tool]),
  ...commitVariables,
]);
const pluginRecords = ["installed_plugins.json", "known_marketplaces.json"];
const loginFiles = new Set([".credentials.json", "auth.json", "hosts.yml"]);
const forcedLogin = /^\s*(forced_login_method|forced_chatgpt_workspace_id)\s*=/;
const tableHeader = /^\s*\[/;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function field(value: Record<string, unknown>, key: string): unknown {
  return value[key];
}

function codeOf(error: unknown): string {
  const code = isObject(error) ? field(error, "code") : undefined;
  return typeof code === "string" ? code : "unknown";
}

async function lstatOrUndefined(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (codeOf(error) === "ENOENT") return undefined;
    throw error;
  }
}

async function privateWrite(path: string, text: string): Promise<void> {
  await writeFile(path, text, { mode: 0o600 });
  if (process.platform !== "win32") await chmod(path, 0o600);
}

async function readRegular(path: string): Promise<string | undefined> {
  const info = await lstatOrUndefined(path);
  if (info === undefined) return undefined;
  if (!info.isFile()) throw new Error("not a regular file");
  return readFile(path, "utf8");
}

async function lockDown(path: string): Promise<void> {
  const info = await lstat(path);
  if (info.isSymbolicLink()) return;
  if (info.isDirectory()) {
    await chmod(path, 0o700);
    for (const entry of await readdir(path)) await lockDown(join(path, entry));
  } else {
    await chmod(path, 0o600);
  }
}

function cleanSettings(text: string, skipped: string[]): string {
  const parsed: unknown = JSON.parse(text);
  if (!isObject(parsed)) throw new Error("not an object");
  const kept = Object.fromEntries(
    Object.entries(parsed).filter(([key]) => !droppedSettings.includes(key)),
  );
  const env = field(kept, "env");
  if (isObject(env)) {
    const entries = Object.entries(env);
    const dropped = entries.filter(([key]) => droppedEnv.has(key.toUpperCase()));
    kept["env"] = Object.fromEntries(entries.filter((entry) => !dropped.includes(entry)));
    skipped.push(...dropped.map(([key]) => `settings.json env ${key}`));
  }
  return `${JSON.stringify(kept, null, 2)}\n`;
}

function cleanCodexConfig(text: string): string {
  let top = true;
  return text
    .split(/(?<=\n)/)
    .filter((line) => {
      if (tableHeader.test(line)) top = false;
      return !(top && forcedLogin.test(line));
    })
    .join("");
}

function mcpOnly(text: string): string | undefined {
  const parsed: unknown = JSON.parse(text);
  const mcpServers = isObject(parsed) ? field(parsed, "mcpServers") : undefined;
  if (!isObject(mcpServers)) return undefined;
  return `${JSON.stringify({ mcpServers }, null, 2)}\n`;
}

function repointed(value: unknown, moved: (text: string) => string): unknown {
  if (typeof value === "string") return moved(value);
  if (Array.isArray(value)) return value.map((item) => repointed(item, moved));
  if (!isObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, repointed(item, moved)]),
  );
}

async function realFolder(path: string): Promise<boolean> {
  const info = await lstatOrUndefined(path).catch(() => undefined);
  return info?.isDirectory() === true && !info.isSymbolicLink();
}

async function ownRecord(to: string, name: string): Promise<string | null | undefined> {
  const folder = join(to, "plugins");
  if (!(await realFolder(to))) return null;
  const folderInfo = await lstatOrUndefined(folder).catch(() => undefined);
  if (folderInfo === undefined) return undefined;
  if (!(await realFolder(folder))) return null;
  const path = join(folder, name);
  const info = await lstatOrUndefined(path).catch(() => undefined);
  if (info === undefined) return undefined;
  if (!info.isFile()) return null;
  const [realTo, realPath] = await Promise.all([realpath(to), realpath(path)]);
  return isInsidePath(realTo, realPath) && realPath !== realTo ? path : null;
}

async function repointPlugins(
  given: readonly string[],
  to: string,
  skipped: string[],
): Promise<void> {
  const resolved = await Promise.all(given.map((path) => realpath(path).catch(() => path)));
  const prefixes = [...new Set([...given, ...resolved])];
  const moved = (text: string) => {
    for (const prefix of prefixes) {
      const rest = text.slice(prefix.length);
      if (
        text.startsWith(prefix) &&
        (rest === "" || rest.startsWith("/") || rest.startsWith("\\"))
      ) {
        return `${to}${rest}`;
      }
    }
    return text;
  };
  for (const name of pluginRecords) {
    const path = await ownRecord(to, name);
    if (path === undefined) continue;
    if (path === null) {
      skipped.push(`plugins/${name}`);
      continue;
    }
    let text: string;
    try {
      const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
      text = `${JSON.stringify(repointed(parsed, moved), null, 2)}\n`;
    } catch (error) {
      console.error(`Satellite left plugins/${name} out of a profile, ${codeOf(error)}`);
      if ((await ownRecord(to, name)) === path) await unlink(path).catch(() => undefined);
      skipped.push(`plugins/${name}`);
      continue;
    }
    if ((await ownRecord(to, name)) === path) await privateWrite(path, text);
    else skipped.push(`plugins/${name}`);
  }
}

export async function copyYourSetup(
  tool: ProfileTool,
  from: YourSources,
  to: string,
): Promise<{ skipped: string[] }> {
  const skipped: string[] = [];
  const attempt = async (name: string, work: () => Promise<void>) => {
    try {
      await work();
    } catch (error) {
      console.error(`Satellite could not copy ${name} into a profile, ${codeOf(error)}`);
      skipped.push(name);
    }
  };
  const rewrite = (name: string, source: string, clean: (text: string) => string | undefined) =>
    attempt(name, async () => {
      const text = await readRegular(source);
      if (text === undefined) return;
      const cleaned = clean(text);
      if (cleaned !== undefined) await privateWrite(join(to, name), cleaned);
    });

  if (tool === "claude") {
    const dropped: string[] = [];
    await rewrite("settings.json", join(from.folder, "settings.json"), (text) =>
      cleanSettings(text, dropped),
    );
    if (!skipped.includes("settings.json")) skipped.push(...dropped);
    if (from.claudeJson !== null) await rewrite(".claude.json", from.claudeJson, mcpOnly);
  }
  if (tool === "codex") {
    await rewrite("config.toml", join(from.folder, "config.toml"), cleanCodexConfig);
  }
  for (const name of listed[tool]) {
    await attempt(name, async () => {
      const source = join(from.folder, name);
      if ((await lstatOrUndefined(source)) === undefined) return;
      const target = join(to, name);
      const isLogin = async (path: string) => {
        const base = path.split(/[\\/]/).pop() ?? "";
        if (loginFiles.has(base)) return true;
        const info = await lstat(path);
        if (!info.isSymbolicLink()) return false;
        const pointed = (await readlink(path)).split(/[\\/]/).pop() ?? "";
        return loginFiles.has(pointed);
      };
      await cp(source, target, {
        filter: async (path) => {
          if (!(await isLogin(path))) return true;
          skipped.push(relative(from.folder, path).replaceAll("\\", "/"));
          return false;
        },
        recursive: true,
        dereference: false,
        verbatimSymlinks: true,
        force: false,
        errorOnExist: true,
      });
      await lockDown(target);
    });
  }
  if (tool === "claude") {
    const given = from.given === undefined ? [from.folder] : [from.given, from.folder];
    await repointPlugins(given, to, skipped);
  }
  return { skipped };
}
