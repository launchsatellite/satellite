import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  realpath,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { copyYourSetup } from "./profile-copy.ts";
import { yourFolders } from "./your-folders.ts";

const windows = process.platform === "win32";
const pluginNames = ["installed_plugins.json", "known_marketplaces.json"];

async function folders() {
  const root = await realpath(await mkdtemp(join(tmpdir(), "satellite copy ")));
  const from = join(root, "from");
  const to = join(root, "to");
  await mkdir(from);
  await mkdir(to);
  return { root, from, to };
}

async function put(base: string, files: Record<string, string>) {
  for (const [name, text] of Object.entries(files)) {
    await mkdir(join(base, name, ".."), { recursive: true });
    await writeFile(join(base, name), text);
  }
}

async function listing(base: string): Promise<string[]> {
  const all = await readdir(base, { recursive: true, withFileTypes: true });
  return all
    .filter((entry) => entry.isFile())
    .map((entry) =>
      join(entry.parentPath, entry.name)
        .slice(base.length + 1)
        .split(sep)
        .join("/"),
    )
    .sort();
}

const claudeFiles = {
  "settings.json": "{}",
  "CLAUDE.md": "x",
  "rules/a.md": "x",
  "skills/s/SKILL.md": "x",
  "agents/a.md": "x",
  "commands/c.md": "x",
  "output-styles/o.md": "x",
  "plugins/p.json": "x",
  "keybindings.json": "[]",
};
const never = {
  ".credentials.json": "secret",
  "auth.json": "secret",
  "hosts.yml": "secret",
  "history.jsonl": "x",
  "projects/p/chat.jsonl": "x",
  "sessions/s.json": "x",
};

describe("copying your setup", () => {
  it("copies exactly the listed entries", async () => {
    const { root, from, to } = await folders();
    await put(from, { ...claudeFiles, ...never });
    await put(root, { "claude.json": JSON.stringify({ mcpServers: { a: {} }, other: 1 }) });
    const { skipped } = await copyYourSetup(
      "claude",
      { folder: from, claudeJson: join(root, "claude.json") },
      to,
    );
    expect(skipped).toEqual([]);
    expect(await listing(to)).toEqual([".claude.json", ...Object.keys(claudeFiles)].sort());
    const codex = await folders();
    await put(codex.from, {
      "config.toml": "model = 'x'\n",
      "AGENTS.md": "x",
      "prompts/p.md": "x",
      "skills/s/SKILL.md": "x",
      ...never,
    });
    await copyYourSetup("codex", { folder: codex.from, claudeJson: null }, codex.to);
    expect(await listing(codex.to)).toEqual(
      ["AGENTS.md", "config.toml", "prompts/p.md", "skills/s/SKILL.md"].sort(),
    );
    const gh = await folders();
    await put(gh.from, { "config.yml": "x", ...never });
    await copyYourSetup("gh", { folder: gh.from, claudeJson: null }, gh.to);
    expect(await listing(gh.to)).toEqual(["config.yml"]);
  });

  it("never copies a login, history or conversations", async () => {
    const { from, to } = await folders();
    await put(from, { ...claudeFiles, ...never });
    await copyYourSetup("claude", { folder: from, claudeJson: null }, to);
    const copied = await listing(to);
    for (const name of Object.keys(never)) expect(copied).not.toContain(name);
    expect(copied.some((name) => name.startsWith("projects") || name.startsWith("sessions"))).toBe(
      false,
    );
  });

  it("drops apiKeyHelper, force login keys and sign-in env keys from settings.json and keeps the rest", async () => {
    const { from, to } = await folders();
    await put(from, {
      "settings.json": JSON.stringify({
        apiKeyHelper: "x",
        forceLoginMethod: "console",
        forceLoginOrgUUID: "x",
        awsAuthRefresh: "x",
        awsCredentialExport: "x",
        gcpAuthRefresh: "x",
        model: "opus",
        permissions: { allow: ["Bash(ls)"] },
        env: {
          ANTHROPIC_API_KEY: "k",
          ANTHROPIC_AUTH_TOKEN: "k",
          CLAUDE_CODE_OAUTH_TOKEN: "k",
          CLAUDE_CODE_USE_BEDROCK: "1",
          CLAUDE_CODE_USE_VERTEX: "1",
          CLAUDE_CODE_USE_FOUNDRY: "1",
          KEEP: "yes",
        },
      }),
    });
    await copyYourSetup("claude", { folder: from, claudeJson: null }, to);
    expect(JSON.parse(await readFile(join(to, "settings.json"), "utf8"))).toEqual({
      model: "opus",
      permissions: { allow: ["Bash(ls)"] },
      env: { KEEP: "yes" },
    });
  });

  it("drops GitHub, Codex and commit variables from settings.json's env and names each one", async () => {
    const { from, to } = await folders();
    const dropped = [
      "GH_TOKEN",
      "GITHUB_TOKEN",
      "GH_ENTERPRISE_TOKEN",
      "GITHUB_ENTERPRISE_TOKEN",
      "OPENAI_API_KEY",
      "CODEX_API_KEY",
      "GIT_AUTHOR_NAME",
      "GIT_AUTHOR_EMAIL",
      "GIT_COMMITTER_NAME",
      "git_committer_email",
    ];
    await put(from, {
      "settings.json": JSON.stringify({
        env: { ...Object.fromEntries(dropped.map((name) => [name, "x"])), KEEP: "yes" },
      }),
    });
    const { skipped } = await copyYourSetup("claude", { folder: from, claudeJson: null }, to);
    expect(JSON.parse(await readFile(join(to, "settings.json"), "utf8"))).toEqual({
      env: { KEEP: "yes" },
    });
    expect(skipped).toEqual(dropped.map((name) => `settings.json env ${name}`));
  });

  it("keeps only mcpServers from .claude.json", async () => {
    const { root, from, to } = await folders();
    await put(root, {
      "claude.json": JSON.stringify({
        oauthAccount: { emailAddress: "a@b.c" },
        userID: "u",
        mcpServers: { docs: { command: "docs" } },
      }),
    });
    await copyYourSetup("claude", { folder: from, claudeJson: join(root, "claude.json") }, to);
    expect(JSON.parse(await readFile(join(to, ".claude.json"), "utf8"))).toEqual({
      mcpServers: { docs: { command: "docs" } },
    });
  });

  it("skips an unreadable settings.json and names it", async () => {
    const { from, to } = await folders();
    await put(from, { "settings.json": "{ nope", "CLAUDE.md": "x" });
    const { skipped } = await copyYourSetup("claude", { folder: from, claudeJson: null }, to);
    expect(skipped).toEqual(["settings.json"]);
    expect(await listing(to)).toEqual(["CLAUDE.md"]);
  });

  it.skipIf(windows)(
    "skips a settings.json that is a link and never follows it out of the folder",
    async () => {
      const { root, from, to } = await folders();
      await put(root, { "outside.json": '{"model":"x"}' });
      await symlink(join(root, "outside.json"), join(from, "settings.json"));
      const { skipped } = await copyYourSetup("claude", { folder: from, claudeJson: null }, to);
      expect(skipped).toEqual(["settings.json"]);
      expect(await listing(to)).toEqual([]);
    },
  );

  it.skipIf(windows)("keeps links in a copied folder as links and files private", async () => {
    const { root, from, to } = await folders();
    await put(root, { "outside.md": "outside" });
    await put(from, { "rules/a.md": "x" });
    await symlink(join(root, "outside.md"), join(from, "rules", "link.md"));
    await copyYourSetup("claude", { folder: from, claudeJson: null }, to);
    expect(await readFile(join(to, "rules", "a.md"), "utf8")).toBe("x");
    expect((await lstat(join(to, "rules", "link.md"))).isSymbolicLink()).toBe(true);
    expect(await readlink(join(to, "rules", "link.md"))).toBe(join(root, "outside.md"));
    expect((await lstat(join(to, "rules", "a.md"))).mode & 0o777).toBe(0o600);
  });

  it("drops Codex's forced login lines and keeps the rest of config.toml", async () => {
    const { from, to } = await folders();
    await put(from, {
      "config.toml": [
        "model = 'gpt'",
        "forced_login_method = 'chatgpt'",
        "forced_chatgpt_workspace_id = 'w'",
        "[projects.x]",
        "forced_login_method = 'keep'",
        "",
      ].join("\n"),
    });
    await copyYourSetup("codex", { folder: from, claudeJson: null }, to);
    expect(await readFile(join(to, "config.toml"), "utf8")).toBe(
      ["model = 'gpt'", "[projects.x]", "forced_login_method = 'keep'", ""].join("\n"),
    );
  });

  it.skipIf(windows)(
    "never copies a login nested in a copied folder, or a link to one",
    async () => {
      const { root, from, to } = await folders();
      await put(root, { "real/auth.json": "secret", "real/skill/SKILL.md": "ok" });
      await put(from, {
        "plugins/x/auth.json": "secret",
        "plugins/x/.credentials.json": "secret",
        "plugins/x/hosts.yml": "secret",
        "plugins/x/keep.json": "ok",
      });
      await put(from, { "skills/a/SKILL.md": "ok" });
      await symlink(join(root, "real", "auth.json"), join(from, "plugins", "x", "login.json"));
      await symlink(join(root, "real", "auth.json"), join(from, "skills", "a", "hosts-link"));
      await symlink(join(root, "real", "skill"), join(from, "skills", "linked"), "junction");
      const { skipped } = await copyYourSetup("claude", { folder: from, claudeJson: null }, to);
      expect(skipped.sort()).toEqual([
        "plugins/x/.credentials.json",
        "plugins/x/auth.json",
        "plugins/x/hosts.yml",
        "plugins/x/login.json",
        "skills/a/hosts-link",
      ]);
      expect(await listing(to)).toEqual(["plugins/x/keep.json", "skills/a/SKILL.md"]);
      expect((await lstat(join(to, "skills", "linked"))).isSymbolicLink()).toBe(true);
    },
  );

  it("points the copied plugin records at the profile's folder when ~/.claude is a link", async () => {
    const { root, from, to } = await folders();
    const home = join(root, "home");
    await mkdir(home);
    const linked = join(home, ".claude");
    await symlink(from, linked, "junction");
    const yours = await yourFolders({}, home);
    expect(yours.claude).toBe(from);
    const installed = {
      version: 2,
      plugins: {
        "docs@market": [
          {
            scope: "user",
            installPath: join(from, "plugins", "cache", "market", "docs", "1.0.0"),
            version: "1.0.0",
          },
        ],
        "lint@market": [{ scope: "user", installPath: join(linked, "plugins", "cache", "lint") }],
      },
    };
    const marketplaces = {
      market: {
        source: { source: "github", repo: "example/market" },
        installLocation: join(from, "plugins", "marketplaces", "market"),
        lastUpdated: "2026-01-01T00:00:00.000Z",
      },
      other: { installLocation: `${from}-elsewhere/market` },
    };
    await put(from, {
      "plugins/installed_plugins.json": JSON.stringify(installed),
      "plugins/known_marketplaces.json": JSON.stringify(marketplaces),
    });
    const sources = { folder: yours.claude, claudeJson: null, given: yours.claudeGiven };
    const { skipped } = await copyYourSetup("claude", sources, to);
    expect(skipped).toEqual([]);
    const read = async (name: string): Promise<unknown> =>
      JSON.parse(await readFile(join(to, "plugins", name), "utf8"));
    expect(await read("installed_plugins.json")).toEqual({
      version: 2,
      plugins: {
        "docs@market": [
          {
            scope: "user",
            installPath: join(to, "plugins", "cache", "market", "docs", "1.0.0"),
            version: "1.0.0",
          },
        ],
        "lint@market": [{ scope: "user", installPath: join(to, "plugins", "cache", "lint") }],
      },
    });
    expect(await read("known_marketplaces.json")).toEqual({
      market: {
        ...marketplaces.market,
        installLocation: join(to, "plugins", "marketplaces", "market"),
      },
      other: { installLocation: `${from}-elsewhere/market` },
    });
    if (!windows) {
      expect((await stat(join(to, "plugins", "installed_plugins.json"))).mode & 0o777).toBe(0o600);
    }
  });

  it.skipIf(windows)(
    "never writes, moves or deletes your setup's records through a linked plugins folder",
    async () => {
      const { root, from, to } = await folders();
      const shared = join(root, "shared-plugins");
      await put(shared, {
        "installed_plugins.json": JSON.stringify({
          version: 2,
          plugins: { "docs@market": [{ installPath: join(from, "plugins", "cache", "docs") }] },
        }),
        "known_marketplaces.json": "{ nope",
      });
      await chmod(join(shared, "installed_plugins.json"), 0o644);
      await symlink(shared, join(from, "plugins"));
      const before = await Promise.all(
        pluginNames.map(async (name) => ({
          text: await readFile(join(shared, name), "utf8"),
          mode: (await stat(join(shared, name))).mode,
        })),
      );
      const { skipped } = await copyYourSetup("claude", { folder: from, claudeJson: null }, to);
      expect(skipped).toEqual(pluginNames.map((name) => `plugins/${name}`));
      const after = await Promise.all(
        pluginNames.map(async (name) => ({
          text: await readFile(join(shared, name), "utf8"),
          mode: (await stat(join(shared, name))).mode,
        })),
      );
      expect(after).toEqual(before);
    },
  );

  it("leaves out a plugin record that isn't JSON and names it", async () => {
    const { from, to } = await folders();
    await put(from, {
      "plugins/installed_plugins.json": "{ nope",
      "plugins/known_marketplaces.json": "{}",
    });
    const { skipped } = await copyYourSetup("claude", { folder: from, claudeJson: null }, to);
    expect(skipped).toEqual(["plugins/installed_plugins.json"]);
    expect(await listing(join(to, "plugins"))).toEqual(["known_marketplaces.json"]);
  });
});
