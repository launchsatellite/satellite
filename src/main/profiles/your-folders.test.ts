import { mkdir, mkdtemp, realpath, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { yourFolders } from "./your-folders.ts";

async function temp() {
  return realpath(await mkdtemp(join(tmpdir(), "satellite folders ")));
}

describe("your folders", () => {
  it("falls back to the usual places under home", async () => {
    const home = await temp();
    expect(await yourFolders({}, home)).toEqual({
      claude: join(home, ".claude"),
      claudeJson: join(home, ".claude.json"),
      claudeGiven: join(home, ".claude"),
      codex: join(home, ".codex"),
      gh:
        process.platform === "win32"
          ? join(home, "AppData", "Roaming", "GitHub CLI")
          : join(home, ".config", "gh"),
    });
  });

  it("follows the variables, and Claude Code's file moves with its folder", async () => {
    const home = await temp();
    const env = {
      CLAUDE_CONFIG_DIR: join(home, "c"),
      CODEX_HOME: join(home, "x"),
      GH_CONFIG_DIR: join(home, "g"),
      XDG_CONFIG_HOME: join(home, "xdg"),
    };
    expect(await yourFolders(env, home)).toEqual({
      claude: join(home, "c"),
      claudeJson: join(home, "c", ".claude.json"),
      claudeGiven: join(home, "c"),
      codex: join(home, "x"),
      gh: join(home, "g"),
    });
    expect((await yourFolders({ XDG_CONFIG_HOME: join(home, "xdg") }, home)).gh).toBe(
      join(home, "xdg", "gh"),
    );
  });

  it("treats an empty variable as unset", async () => {
    const home = await temp();
    expect((await yourFolders({ CODEX_HOME: "" }, home)).codex).toBe(join(home, ".codex"));
  });

  it("puts GitHub's folder in AppData on Windows unless XDG_CONFIG_HOME is set, as gh does", async () => {
    const home = "C:\\Users\\someone";
    expect((await yourFolders({ APPDATA: "C:\\Roam" }, home, "win32")).gh).toBe(
      "C:\\Roam\\GitHub CLI",
    );
    expect((await yourFolders({}, home, "win32")).gh).toBe(
      "C:\\Users\\someone\\AppData\\Roaming\\GitHub CLI",
    );
    expect(
      (await yourFolders({ XDG_CONFIG_HOME: "C:\\Xdg", APPDATA: "C:\\Roam" }, home, "win32")).gh,
    ).toBe("C:\\Xdg\\gh");
  });

  it("resolves links when the folder exists and keeps the text when it does not", async () => {
    const home = await temp();
    await mkdir(join(home, "real"));
    await symlink(join(home, "real"), join(home, ".claude"), "junction");
    const found = await yourFolders({}, home);
    expect(found.claude).toBe(join(home, "real"));
    expect(found.codex).toBe(join(home, ".codex"));
  });
});
