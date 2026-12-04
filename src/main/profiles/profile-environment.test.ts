import { describe, expect, it } from "vitest";
import { applyOverlay, emptyOverlay, overlayLines, profileOverlay } from "./profile-environment.ts";
import type { StoredProfile } from "./profile-store.ts";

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
  GIT_AUTHOR_NAME: "Someone",
};

function profile(parts: StoredProfile["parts"]): StoredProfile {
  return { id: "6f1c2a7e-3b4d-4c5e-9f60-000000000001", name: "Work", hue: "sky", parts };
}

function applied(stored: StoredProfile, env: Record<string, string> = shellEnvironment) {
  return applyOverlay(env, profileOverlay(stored), "darwin");
}

describe("profileOverlay and applyOverlay", () => {
  it("your setup returns the environment unchanged", () => {
    expect(profileOverlay(undefined)).toEqual(emptyOverlay);
    expect(applyOverlay({ ...shellEnvironment }, profileOverlay(undefined), "darwin")).toEqual(
      shellEnvironment,
    );
  });

  it("own Claude Code sets CLAUDE_CONFIG_DIR and removes its sign-in variables and cloud switches", () => {
    expect(applied(profile({ claude: "/profiles/work/claude", codex: null }))).toEqual({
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
    expect(applied(profile({ claude: null, codex: "/profiles/work/codex" }))).toEqual({
      ...shellEnvironment,
      OPENAI_API_KEY: undefined,
      CODEX_API_KEY: undefined,
      CODEX_HOME: "/profiles/work/codex",
    });
  });

  it("own parts override a CLAUDE_CONFIG_DIR or CODEX_HOME the shell already set", () => {
    const env = applied(profile({ claude: "/p/claude", codex: "/p/codex" }), {
      CLAUDE_CONFIG_DIR: "/mine/claude",
      CODEX_HOME: "/mine/codex",
    });
    expect([env["CLAUDE_CONFIG_DIR"], env["CODEX_HOME"]]).toEqual(["/p/claude", "/p/codex"]);
  });

  it("on win32 removal ignores case", () => {
    const env = applyOverlay(
      { Path: "C:\\Windows", openai_api_key: "d", Codex_Home: "C:\\mine\\codex" },
      profileOverlay(profile({ claude: null, codex: "C:\\p\\codex" })),
      "win32",
    );
    expect(env).toEqual({ Path: "C:\\Windows", CODEX_HOME: "C:\\p\\codex" });
  });

  it("elsewhere removal keeps a variable whose case differs", () => {
    const env = applyOverlay(
      { openai_api_key: "d" },
      { ...emptyOverlay, remove: ["OPENAI_API_KEY"] },
      "linux",
    );
    expect(env).toEqual({ openai_api_key: "d" });
  });

  it("the page's lines list the folders, then what is removed", () => {
    const show = (folder: string) => folder.replace("/p", "~");
    expect(
      overlayLines(profileOverlay(profile({ claude: "/p/claude", codex: "/p/codex" })), show),
    ).toEqual({
      set: [
        ["CLAUDE_CONFIG_DIR", "/p/claude", "~/claude"],
        ["CODEX_HOME", "/p/codex", "~/codex"],
      ],
      removed: [
        "ANTHROPIC_API_KEY",
        "ANTHROPIC_AUTH_TOKEN",
        "CLAUDE_CODE_OAUTH_TOKEN",
        "CLAUDE_CODE_USE_BEDROCK",
        "CLAUDE_CODE_USE_VERTEX",
        "CLAUDE_CODE_USE_FOUNDRY",
        "OPENAI_API_KEY",
        "CODEX_API_KEY",
      ],
    });
  });
});
