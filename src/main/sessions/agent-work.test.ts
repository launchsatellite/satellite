import { describe, expect, it } from "vitest";
import {
  allRested,
  placed,
  workspaceAt,
  rested,
  workPlaces,
  type AgentWork,
} from "./agent-work.ts";

const folders = [
  { key: "main", path: "/repo" },
  { key: "auth", path: "/repo/.claude/worktrees/auth" },
  { key: "billing", path: "/data/satellite/worktrees/repo/billing" },
];
const none: AgentWork = new Map();

describe("workspaceAt", () => {
  it("finds the deepest workspace that holds the path, with the file inside it", () => {
    expect(
      workspaceAt(folders, "main", "/repo/.claude/worktrees/auth/src/login.ts", "linux"),
    ).toEqual({
      workspace: "auth",
      file: "src/login.ts",
    });
    expect(workspaceAt(folders, "main", "/data/satellite/worktrees/repo/billing", "linux")).toEqual(
      {
        workspace: "billing",
        file: "",
      },
    );
  });

  it("places nothing in the session's own workspace, outside the project or for a bad path", () => {
    expect(workspaceAt(folders, "main", "/repo/src/app.ts", "linux")).toBeUndefined();
    expect(
      workspaceAt(folders, "auth", "/repo/.claude/worktrees/auth/a.ts", "linux"),
    ).toBeUndefined();
    expect(workspaceAt(folders, "main", "/elsewhere/a.ts", "linux")).toBeUndefined();
    expect(workspaceAt(folders, "main", "src/app.ts", "linux")).toBeUndefined();
    expect(workspaceAt(folders, "main", "", "linux")).toBeUndefined();
    expect(
      workspaceAt(folders, "main", `/repo/.claude/worktrees/auth/${"a".repeat(4096)}`, "linux"),
    ).toBeUndefined();
  });

  it("never names a file by climbing out, as a folded macOS path would", () => {
    const mac = [
      { key: "main", path: "/Volumes/Work/Repo" },
      { key: "auth", path: "/Volumes/Work/Repo/.claude/worktrees/auth" },
    ];
    expect(
      workspaceAt(mac, "main", "/volumes/work/repo/.claude/worktrees/auth/a.ts", "darwin"),
    ).toEqual({ workspace: "auth", file: "" });
    const decomposed = "/data/cafe\u0301/wt/a.ts";
    expect(
      workspaceAt([{ key: "wt", path: "/data/caf\u00e9/wt" }], "main", decomposed, "darwin"),
    ).toEqual({ workspace: "wt", file: "" });
  });

  it("reads Windows paths on Windows", () => {
    const windows = [
      { key: "main", path: "C:\\repo" },
      { key: "auth", path: "C:\\repo\\.claude\\worktrees\\auth" },
    ];
    expect(
      workspaceAt(windows, "main", "c:\\Repo\\.claude\\worktrees\\auth\\a.ts", "win32"),
    ).toEqual({
      workspace: "auth",
      file: "a.ts",
    });
  });
});

describe("agent places", () => {
  it("moves an agent to its latest workspace and rests it at its stop", () => {
    let work = placed(none, "a1", "auth", "src/login.ts", 1);
    work = placed(work, "a1", "billing", null, 2);
    expect(workPlaces(work)).toEqual([{ workspace: "billing", active: true, at: 2, file: null }]);
    work = rested(work, "a1", 5);
    expect(workPlaces(work)).toEqual([{ workspace: "billing", active: false, at: 5, file: null }]);
  });

  it("keeps a workspace working while any of its agents works, with the latest file", () => {
    let work = placed(none, "a1", "auth", "a.ts", 1);
    work = placed(work, "a2", "auth", "b.ts", 2);
    work = rested(work, "a2", 3);
    expect(workPlaces(work)).toEqual([{ workspace: "auth", active: true, at: 2, file: "b.ts" }]);
    expect(workPlaces(allRested(work, 4))).toEqual([
      { workspace: "auth", active: false, at: 4, file: "b.ts" },
    ]);
  });

  it("never takes a stop for a newer step", () => {
    let work = placed(none, "a1", "auth", "a.ts", 1);
    work = placed(work, "a2", "auth", "b.ts", 2);
    work = rested(work, "a1", 3);
    expect(workPlaces(work)).toEqual([{ workspace: "auth", active: true, at: 2, file: "b.ts" }]);
  });

  it("keeps every working agent and the 16 most recently at rest, up to 64", () => {
    let work = none;
    for (let index = 0; index < 20; index += 1) {
      work = rested(
        placed(work, `r${String(index)}`, "billing", null, index),
        `r${String(index)}`,
        index,
      );
    }
    expect([...work.keys()]).toEqual(
      Array.from({ length: 16 }, (_, index) => `r${String(index + 4)}`),
    );
    for (let index = 0; index < 50; index += 1) {
      work = placed(work, `w${String(index)}`, "auth", null, 100 + index);
    }
    expect(work.size).toBe(64);
    expect(work.has("w0")).toBe(true);
    expect(work.has("r4")).toBe(false);
    expect(workPlaces(work).find(({ workspace }) => workspace === "auth")?.active).toBe(true);
  });

  it("leaves an unknown or resting agent as it was", () => {
    const work = rested(placed(none, "a1", "auth", null, 1), "a1", 2);
    expect(rested(work, "a1", 3)).toBe(work);
    expect(rested(work, "a9", 3)).toBe(work);
    expect(allRested(work, 3)).toBe(work);
  });
});
