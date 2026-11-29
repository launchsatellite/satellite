import { describe, expect, it } from "vitest";
import type { WorkspaceView } from "../../shared/bridge-contract.ts";
import { worktreeWords } from "./worktree-words.ts";

function words(change: Partial<WorkspaceView>): string {
  return worktreeWords({
    key: "main",
    name: "tax-tests",
    branch: "tax-tests",
    ahead: null,
    behind: null,
    changed: null,
    changedLate: false,
    outside: true,
    inside: "main",
    ...change,
  });
}

describe("worktreeWords", () => {
  it("leaves out what is unknown and never shows it as zero", () => {
    expect(words({})).toBe("");
    expect(words({ changed: 3 })).toBe("3 uncommitted files");
    expect(words({ ahead: 1, behind: 0 })).toBe("1 commit ahead");
    expect(words({ changed: 0, ahead: 2, behind: 4 })).toBe(
      "No uncommitted files, 2 commits ahead",
    );
  });

  it("says not on a remote without counts from an upstream, even one that is gone", () => {
    expect(words({ changed: 1, ahead: 2 })).toBe("1 uncommitted file, 2 commits not on a remote");
    expect(words({ changed: 0, ahead: 0 })).toBe("No uncommitted files");
  });
});
