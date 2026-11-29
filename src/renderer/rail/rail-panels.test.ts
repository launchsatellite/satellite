import { describe, expect, it } from "vitest";
import { openByDefault, panelAfter } from "./rail-panels.ts";

describe("openByDefault", () => {
  it("opens the reading panels only on a main workspace with no changes", () => {
    expect([...openByDefault(true, false)]).toEqual(["worktrees", "commits", "files"]);
    for (const [main, changed] of [
      [true, true],
      [false, false],
      [false, true],
    ] as const) {
      expect([...openByDefault(main, changed)]).toEqual(["ready", "changes", "files"]);
    }
  });
});

describe("panelAfter", () => {
  it("stays on a panel that still shows and else takes the next one", () => {
    expect(panelAfter("running", ["changes", "running", "files"])).toBe("running");
    expect(panelAfter("running", ["changes", "commits", "files"])).toBe("commits");
    expect(panelAfter("running", ["changes", "files"])).toBe("files");
  });
});
