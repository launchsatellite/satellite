import { describe, expect, it } from "vitest";
import type { PullRequestFound } from "../../shared/bridge-contract.ts";
import { rowPixel, rowReadout } from "./row-readout.ts";

function found(change: Partial<PullRequestFound> = {}): PullRequestFound {
  return {
    kind: "found",
    number: 12,
    url: "https://github.com/example-org/verify-repo/pull/12",
    host: "github.com",
    state: "open",
    base: "main",
    head: "alpha",
    crossRepository: false,
    mergeable: "mergeable",
    mergeState: "clean",
    review: "none",
    reviewers: [],
    counts: { failed: 0, pending: 0, passed: 3, total: 3 },
    needs: [],
    headOid: null,
    checks: [],
    detail: { kind: "read", openThreads: 0, moreThreads: 0 },
    branch: "alpha",
    ...change,
  };
}

describe("rowReadout", () => {
  it("reads Ready over the number once nothing blocks the merge", () => {
    expect(rowReadout(found(), "idle", 2, true)).toBe("ready");
    expect(rowReadout(found(), "working", 0, false)).toBe("ready");
    expect(rowReadout(found(), "done", 0, false)).toBe("ready");
  });

  it("never reads Ready while a session in the workspace needs you", () => {
    expect(rowReadout(found(), "needs-you", 0, false)).toBe("number");
  });

  it("reads the number while anything blocks or the pull request is a draft", () => {
    expect(rowReadout(found({ review: "review-required" }), "idle", 0, false)).toBe("number");
    expect(rowReadout(found({ mergeable: "conflicting" }), "idle", 0, false)).toBe("number");
    expect(rowReadout(found({ state: "draft" }), "idle", 0, false)).toBe("number");
    const pending = { failed: 0, pending: 1, passed: 2, total: 3 };
    expect(rowReadout(found({ counts: pending }), "idle", 0, false)).toBe("number");
  });

  it("keeps merged first and falls back to processes, then commits ahead", () => {
    expect(rowReadout(found({ state: "merged" }), "needs-you", 1, true)).toBe("merged");
    expect(rowReadout(null, "idle", 1, true)).toBe("processes");
    expect(rowReadout(null, "idle", 0, true)).toBe("ahead");
    expect(rowReadout(null, "idle", 0, false)).toBeNull();
  });
});

describe("rowPixel", () => {
  it("shows Ready over the session unless the session needs you", () => {
    expect(rowPixel(found(), "working")).toBe("ready");
    expect(rowPixel(found(), "needs-you")).toBe("needs-you");
  });

  it("never shows Ready for passing checks while something else blocks", () => {
    expect(rowPixel(found({ review: "review-required" }), "idle")).toBe("idle");
    expect(rowPixel(found({ review: "review-required" }), "done")).toBe("done");
  });

  it("lets failing or pending checks outrank a calmer session", () => {
    const failed = { failed: 1, pending: 0, passed: 2, total: 3 };
    const pending = { failed: 0, pending: 1, passed: 2, total: 3 };
    expect(rowPixel(found({ counts: failed }), "working")).toBe("needs-you");
    expect(rowPixel(found({ counts: pending }), "done")).toBe("working");
    expect(rowPixel(null, "running")).toBe("running");
  });

  it("adds nothing for a merged pull request, so the session's own state shows", () => {
    expect(rowPixel(found({ state: "merged" }), "idle")).toBe("idle");
    expect(rowPixel(found({ state: "merged" }), "running")).toBe("running");
  });
});
