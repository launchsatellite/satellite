import { describe, expect, it } from "vitest";
import type { ChangesList } from "../../shared/bridge-contract.ts";
import { commitsAfter } from "./kept-commits.ts";

const commits = { entries: [{ oid: "abcdef0", subject: "One" }], more: false, recent: true };

function answer(change: Partial<ChangesList>) {
  const value: ChangesList = {
    branch: "topic",
    head: null,
    readAt: 0,
    base: null,
    ahead: null,
    behind: null,
    conflict: null,
    commits: null,
    changes: { kind: "unavailable", reason: "failed" },
    ...change,
  };
  return { ok: true as const, value };
}

describe("commitsAfter", () => {
  const good = answer({ commits, changes: { kind: "unavailable", reason: "main-workspace" } });
  const kept = commitsAfter(undefined, good);
  const broken = { ok: false as const, error: { code: "failed" as const, message: "No" } };

  it("keeps the last good list marked stale through a failed read, and clears the mark after", () => {
    const stale = { list: commits, base: null, branch: "topic", stale: true };
    expect(kept).toEqual({ ...stale, stale: false });
    for (const failed of [answer({}), answer({ branch: null }), broken]) {
      expect(commitsAfter(kept, failed)).toEqual(stale);
      expect(commitsAfter(commitsAfter(kept, failed), good)).toEqual(kept);
    }
  });

  it("keeps no empty list through a failed read, so its error can show", () => {
    const empty = commitsAfter(undefined, answer({ commits: { ...commits, entries: [] } }));
    for (const failed of [answer({}), broken]) {
      expect(commitsAfter(empty, failed)).toMatchObject({ list: null, stale: false });
    }
  });

  it("drops the list for another branch and for one with no commits", () => {
    const none = answer({ changes: { kind: "unavailable", reason: "no-commits" } });
    for (const other of [answer({ branch: "other" }), none]) {
      expect(commitsAfter(kept, other)).toMatchObject({ list: null, stale: false });
    }
  });

  it("takes newer commits from an answer whose changes failed", () => {
    const newer = { ...commits, entries: [] };
    expect(commitsAfter(kept, answer({ branch: "other", commits: newer }))).toMatchObject({
      list: newer,
      branch: "other",
      stale: false,
    });
  });
});
