import { describe, expect, it } from "vitest";
import type { PullRequestFound } from "../../shared/bridge-contract.ts";
import { foundOf, settled, withoutProject } from "./use-pull-requests.ts";

const threads = { kind: "read", openThreads: 2, moreThreads: 0 } as const;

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
    detail: null,
    branch: "alpha",
    ...change,
  };
}

describe("settled", () => {
  const before = settled(undefined, found({ detail: threads }));

  it("keeps the threads of the same pull request and branch, also through a trouble", () => {
    expect(foundOf(settled(before, found()))?.detail).toEqual(threads);
    const offline = settled(before, { kind: "unavailable", reason: "offline" });
    expect(foundOf(settled(offline, found()))?.detail).toEqual(threads);
  });

  it("never shows them on another pull request or branch", () => {
    for (const other of [
      found({ url: "https://github.com/example-org/verify-repo/pull/13", number: 13 }),
      found({ url: "https://github.com/another-org/verify-repo/pull/12" }),
      found({ branch: "beta" }),
    ]) {
      expect(foundOf(settled(before, other))?.detail).toBeNull();
    }
  });
});

describe("withoutProject", () => {
  it("drops every read of a project that changed accounts and keeps the others", () => {
    const entries = new Map([
      ["p1/main", 1],
      ["p1/alpha", 2],
      ["p10/main", 3],
    ]);
    expect([...withoutProject(entries, "p1")]).toEqual([["p10/main", 3]]);
    const untouched = new Map([["p2/main", 4]]);
    expect(withoutProject(untouched, "p1")).toBe(untouched);
  });
});
