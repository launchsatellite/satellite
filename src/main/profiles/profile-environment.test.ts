import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bridgeRequests } from "../../shared/bridge-contract.ts";
import { signInVariables } from "../../shared/profiles.ts";
import { applyOverlay, emptyOverlay, overlayLines, profileOverlay } from "./profile-environment.ts";
import type { StoredProfile } from "./profile-store.ts";

const kept = {
  PATH: "/usr/bin",
  HOME: "/home/someone",
  ANTHROPIC_MODEL: "opus",
  ANTHROPIC_BASE_URL: "https://proxy.example.com",
  CLAUDE_CODE_USE_POWERSHELL_TOOL: "1",
  GH_TOKEN: "f",
  GIT_AUTHOR_NAME: "Someone",
};
const signIns = (names: readonly string[]) => Object.fromEntries(names.map((name) => [name, "x"]));
const claudeSignIns = signIns(signInVariables.claude);
const codexSignIns = signIns(signInVariables.codex);
const shellEnvironment = { ...kept, ...claudeSignIns, ...codexSignIns };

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

  it("own Claude Code sets its two folders and removes its sign-in variables and cloud switches", () => {
    expect(applied(profile({ claude: "/profiles/work/claude", codex: null }))).toEqual({
      ...kept,
      ...codexSignIns,
      CLAUDE_CONFIG_DIR: "/profiles/work/claude",
      ANTHROPIC_CONFIG_DIR: join("/profiles/work/claude", "anthropic"),
    });
  });

  it("own Codex sets CODEX_HOME, removes its sign-in variables and leaves Claude Code's alone", () => {
    expect(applied(profile({ claude: null, codex: "/profiles/work/codex" }))).toEqual({
      ...kept,
      ...claudeSignIns,
      CODEX_HOME: "/profiles/work/codex",
    });
  });

  it("own parts override folders the shell already set", () => {
    const env = applied(profile({ claude: "/p/claude", codex: "/p/codex" }), {
      CLAUDE_CONFIG_DIR: "/mine/claude",
      ANTHROPIC_CONFIG_DIR: "/mine/anthropic",
      CODEX_HOME: "/mine/codex",
    });
    expect(env).toEqual({
      CLAUDE_CONFIG_DIR: "/p/claude",
      ANTHROPIC_CONFIG_DIR: join("/p/claude", "anthropic"),
      CODEX_HOME: "/p/codex",
    });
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

  it("the page's lines list the folders, then what is removed, within what the bridge carries", () => {
    const show = (folder: string) => folder.replace("/p", "~");
    const consoleFolder = join("/p/claude", "anthropic");
    const lines = overlayLines(
      profileOverlay(profile({ claude: "/p/claude", codex: "/p/codex" })),
      show,
    );
    expect(lines).toEqual({
      set: [
        ["CLAUDE_CONFIG_DIR", "/p/claude", "~/claude"],
        ["ANTHROPIC_CONFIG_DIR", consoleFolder, show(consoleFolder)],
        ["CODEX_HOME", "/p/codex", "~/codex"],
      ],
      removed: [...signInVariables.claude, ...signInVariables.codex],
    });
    expect(bridgeRequests["profiles.environment"].response.safeParse(lines).success).toBe(true);
  });
});
