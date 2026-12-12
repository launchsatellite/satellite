import { describe, expect, it } from "vitest";
import { applyOverlay } from "../profiles/profile-environment.ts";
import { workspaceOverlay } from "./workspace-environment.ts";

describe("workspaceOverlay", () => {
  it("names the place and its block", () => {
    expect(workspaceOverlay({ project: "my app", workspace: "calm-orbit" }, 20_010).set).toEqual({
      SATELLITE_PROJECT: "my app",
      SATELLITE_WORKSPACE: "calm-orbit",
      SATELLITE_PORT: "20010",
    });
  });

  it.each([
    "a\nB=1",
    "a\0B=1",
    "a\rb",
    "a\u{1b}[2Jb",
    "a\u{202e}b",
    "a\u{2028}b",
    "",
    "a".repeat(256),
  ])("leaves out the name %j, which could start a second variable or hide what it says", (name) => {
    expect(workspaceOverlay({ project: name, workspace: name }, 20_000).set).toEqual({
      SATELLITE_PORT: "20000",
    });
  });

  it("replaces what Satellite's own start handed down, whatever its case on Windows", () => {
    const inherited = { PATH: "/usr/bin", Satellite_Port: "20390", SATELLITE_PROJECT: "outer" };
    const overlay = workspaceOverlay({ project: "bad\nname", workspace: "main" }, undefined);
    expect(applyOverlay(inherited, overlay, "win32")).toEqual({
      PATH: "/usr/bin",
      SATELLITE_WORKSPACE: "main",
    });
  });
});
