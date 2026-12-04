import { describe, expect, it } from "vitest";
import { applyOverlay, emptyOverlay, overlayLines, profileOverlay } from "./profile-environment.ts";
import type { StoredProfile } from "./profile-store.ts";

const gh = "/opt/tools/bin/gh";
const helper = "credential.https://github.com.helper";
const shellEnvironment = {
  PATH: "/usr/bin",
  HOME: "/home/someone",
  ANTHROPIC_API_KEY: "a",
  ANTHROPIC_AUTH_TOKEN: "b",
  CLAUDE_CODE_OAUTH_TOKEN: "c",
  CLAUDE_CODE_USE_BEDROCK: "1",
  CLAUDE_CODE_USE_VERTEX: "1",
  CLAUDE_CODE_USE_FOUNDRY: "1",
  OPENAI_API_KEY: "d",
  CODEX_API_KEY: "e",
  GH_TOKEN: "f",
  GITHUB_TOKEN: "g",
  GH_ENTERPRISE_TOKEN: "h",
  GITHUB_ENTERPRISE_TOKEN: "i",
  GIT_AUTHOR_NAME: "Someone",
  GIT_AUTHOR_EMAIL: "someone@example.com",
  GIT_COMMITTER_NAME: "Someone",
  GIT_COMMITTER_EMAIL: "someone@example.com",
};

function profile(overrides: Partial<StoredProfile> = {}): StoredProfile {
  return {
    id: "6f1c2a7e-3b4d-4c5e-9f60-000000000001",
    name: "Work",
    hue: "sky",
    parts: { claude: null, codex: null, gh: null },
    commits: null,
    ...overrides,
  };
}

function applied(stored: StoredProfile, env: Record<string, string> = shellEnvironment) {
  return applyOverlay(env, profileOverlay(stored, gh), "darwin");
}

describe("profileOverlay and applyOverlay", () => {
  it("your setup returns the environment unchanged", () => {
    expect(profileOverlay(undefined, gh)).toEqual(emptyOverlay);
    expect(applyOverlay({ ...shellEnvironment }, profileOverlay(undefined, gh), "darwin")).toEqual(
      shellEnvironment,
    );
  });

  it("own Claude Code sets CLAUDE_CONFIG_DIR and removes its sign-in variables and cloud switches", () => {
    const parts = { claude: "/profiles/work/claude", codex: null, gh: null };
    expect(applied(profile({ parts }))).toEqual({
      ...shellEnvironment,
      ANTHROPIC_API_KEY: undefined,
      ANTHROPIC_AUTH_TOKEN: undefined,
      CLAUDE_CODE_OAUTH_TOKEN: undefined,
      CLAUDE_CODE_USE_BEDROCK: undefined,
      CLAUDE_CODE_USE_VERTEX: undefined,
      CLAUDE_CODE_USE_FOUNDRY: undefined,
      CLAUDE_CONFIG_DIR: "/profiles/work/claude",
    });
  });

  it("own Codex sets CODEX_HOME and removes its two sign-in variables", () => {
    const parts = { claude: null, codex: "/profiles/work/codex", gh: null };
    expect(applied(profile({ parts }))).toEqual({
      ...shellEnvironment,
      OPENAI_API_KEY: undefined,
      CODEX_API_KEY: undefined,
      CODEX_HOME: "/profiles/work/codex",
    });
  });

  it("own GitHub sets GH_CONFIG_DIR, removes its four sign-in variables and signs git in with gh", () => {
    const parts = { claude: null, codex: null, gh: "/profiles/work/gh" };
    expect(applied(profile({ parts }))).toEqual({
      ...shellEnvironment,
      GH_TOKEN: undefined,
      GITHUB_TOKEN: undefined,
      GH_ENTERPRISE_TOKEN: undefined,
      GITHUB_ENTERPRISE_TOKEN: undefined,
      GH_CONFIG_DIR: "/profiles/work/gh",
      GIT_CONFIG_COUNT: "2",
      GIT_CONFIG_KEY_0: helper,
      GIT_CONFIG_VALUE_0: "",
      GIT_CONFIG_KEY_1: helper,
      GIT_CONFIG_VALUE_1: `!"${gh}" auth git-credential`,
    });
  });

  it("own GitHub without gh still clears every other credential helper for github.com", () => {
    const parts = { claude: null, codex: null, gh: "/profiles/work/gh" };
    expect(profileOverlay(profile({ parts }), undefined).gitConfig).toEqual([[helper, ""]]);
  });

  it("own parts override a CLAUDE_CONFIG_DIR, CODEX_HOME or GH_CONFIG_DIR the shell already set", () => {
    const parts = { claude: "/p/claude", codex: "/p/codex", gh: "/p/gh" };
    const env = applied(profile({ parts }), {
      CLAUDE_CONFIG_DIR: "/mine/claude",
      CODEX_HOME: "/mine/codex",
      GH_CONFIG_DIR: "/mine/gh",
    });
    expect([env["CLAUDE_CONFIG_DIR"], env["CODEX_HOME"], env["GH_CONFIG_DIR"]]).toEqual([
      "/p/claude",
      "/p/codex",
      "/p/gh",
    ]);
  });

  it("own commits set user.name and user.email and remove the four GIT_AUTHOR and GIT_COMMITTER variables", () => {
    const commits = { name: "Work Name", email: "work@example.com" };
    expect(applied(profile({ commits }))).toEqual({
      PATH: "/usr/bin",
      HOME: "/home/someone",
      ANTHROPIC_API_KEY: "a",
      ANTHROPIC_AUTH_TOKEN: "b",
      CLAUDE_CODE_OAUTH_TOKEN: "c",
      CLAUDE_CODE_USE_BEDROCK: "1",
      CLAUDE_CODE_USE_VERTEX: "1",
      CLAUDE_CODE_USE_FOUNDRY: "1",
      OPENAI_API_KEY: "d",
      CODEX_API_KEY: "e",
      GH_TOKEN: "f",
      GITHUB_TOKEN: "g",
      GH_ENTERPRISE_TOKEN: "h",
      GITHUB_ENTERPRISE_TOKEN: "i",
      GIT_CONFIG_COUNT: "2",
      GIT_CONFIG_KEY_0: "user.name",
      GIT_CONFIG_VALUE_0: "Work Name",
      GIT_CONFIG_KEY_1: "user.email",
      GIT_CONFIG_VALUE_1: "work@example.com",
    });
  });

  it("git config entries append after existing GIT_CONFIG_COUNT entries", () => {
    const commits = { name: "Work Name", email: "work@example.com" };
    const env = applied(profile({ commits }), {
      GIT_CONFIG_COUNT: "2",
      GIT_CONFIG_KEY_0: "core.fsmonitor",
      GIT_CONFIG_VALUE_0: "",
      GIT_CONFIG_KEY_1: "user.name",
      GIT_CONFIG_VALUE_1: "Shell Name",
    });
    expect(env).toEqual({
      GIT_CONFIG_COUNT: "4",
      GIT_CONFIG_KEY_0: "core.fsmonitor",
      GIT_CONFIG_VALUE_0: "",
      GIT_CONFIG_KEY_1: "user.name",
      GIT_CONFIG_VALUE_1: "Shell Name",
      GIT_CONFIG_KEY_2: "user.name",
      GIT_CONFIG_VALUE_2: "Work Name",
      GIT_CONFIG_KEY_3: "user.email",
      GIT_CONFIG_VALUE_3: "work@example.com",
    });
  });

  it("git config entries start over when the count is missing or not a number", () => {
    const commits = { name: "Work Name", email: "work@example.com" };
    const counts: Record<string, string>[] = [{}, { GIT_CONFIG_COUNT: "two" }];
    for (const count of counts) {
      const env = applied(profile({ commits }), {
        ...count,
        GIT_CONFIG_KEY_0: "core.pager",
        GIT_CONFIG_VALUE_0: "less",
        GIT_CONFIG_KEY_5: "core.editor",
        GIT_CONFIG_VALUE_5: "vi",
      });
      expect(env).toEqual({
        GIT_CONFIG_COUNT: "2",
        GIT_CONFIG_KEY_0: "user.name",
        GIT_CONFIG_VALUE_0: "Work Name",
        GIT_CONFIG_KEY_1: "user.email",
        GIT_CONFIG_VALUE_1: "work@example.com",
      });
    }
  });

  it("on win32 removal ignores case", () => {
    const parts = { claude: null, codex: null, gh: "C:\\p\\gh" };
    const env = applyOverlay(
      { Path: "C:\\Windows", gh_token: "f", Gh_Config_Dir: "C:\\mine\\gh", git_config_count: "1" },
      profileOverlay(profile({ parts }), undefined),
      "win32",
    );
    expect(env).toEqual({
      Path: "C:\\Windows",
      GH_CONFIG_DIR: "C:\\p\\gh",
      GIT_CONFIG_COUNT: "2",
      GIT_CONFIG_KEY_1: helper,
      GIT_CONFIG_VALUE_1: "",
    });
  });

  it("elsewhere removal keeps a variable whose case differs", () => {
    const env = applyOverlay({ gh_token: "f" }, { ...emptyOverlay, remove: ["GH_TOKEN"] }, "linux");
    expect(env).toEqual({ gh_token: "f" });
  });

  it("the credential helper quotes a gh path with spaces", () => {
    const parts = { claude: null, codex: null, gh: "/p/gh" };
    const overlay = profileOverlay(profile({ parts }), "/Applications/My Tools/gh");
    expect(overlay.gitConfig).toContainEqual([
      helper,
      '!"/Applications/My Tools/gh" auth git-credential',
    ]);
    expect(
      profileOverlay(profile({ parts }), 'C:\\Program Files\\GitHub CLI\\"$`gh.exe').gitConfig,
    ).toContainEqual([
      helper,
      '!"C:\\\\Program Files\\\\GitHub CLI\\\\\\"\\$\\`gh.exe" auth git-credential',
    ]);
  });

  it("the page's lines list the folders, then each git config pair, then what is removed", () => {
    const parts = { claude: "/p/claude", codex: null, gh: null };
    const commits = { name: "Work Person", email: "work@example.com" };
    const show = (folder: string) => folder.replace("/p", "~");
    expect(overlayLines(profileOverlay(profile({ parts, commits }), gh), show)).toEqual({
      set: [
        ["CLAUDE_CONFIG_DIR", "/p/claude", "~/claude"],
        ["git config user.name", "Work Person", "Work Person"],
        ["git config user.email", "work@example.com", "work@example.com"],
      ],
      removed: [
        "ANTHROPIC_API_KEY",
        "ANTHROPIC_AUTH_TOKEN",
        "CLAUDE_CODE_OAUTH_TOKEN",
        "CLAUDE_CODE_USE_BEDROCK",
        "CLAUDE_CODE_USE_VERTEX",
        "CLAUDE_CODE_USE_FOUNDRY",
        "GIT_AUTHOR_NAME",
        "GIT_AUTHOR_EMAIL",
        "GIT_COMMITTER_NAME",
        "GIT_COMMITTER_EMAIL",
      ],
    });
  });
});
