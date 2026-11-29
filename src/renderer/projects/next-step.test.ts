import { describe, expect, it } from "vitest";
import type { PullRequestFound } from "../../shared/bridge-contract.ts";
import type { PullRequestEntry } from "../pull-request/use-pull-requests.ts";
import { countSince, nextStep, pullRequestFacts, type NextStepFacts } from "./next-step.ts";

const head = "a".repeat(40);

const clear: NextStepFacts = {
  sessions: [{ status: "done", hooksOff: false }],
  agreed: true,
  nestedAlone: false,
  archivable: true,
  holds: false,
  answered: true,
  current: true,
  merged: false,
  headOid: head,
  needs: [],
  clear: true,
  unopened: false,
  unreadable: false,
  whole: true,
  head,
  uncommitted: 0,
  unpushed: 0,
};

function step(facts: Partial<NextStepFacts>) {
  return nextStep({ ...clear, ...facts });
}

describe("nextStep", () => {
  it("offers the first step that applies", () => {
    expect(step({})).toBe("merge");
    expect(step({ unopened: true })).toBe("review");
    expect(step({ unopened: true, needs: ["conflicts"] })).toBe("blocked");
    expect(step({ unopened: true, needs: ["review"] })).toBe("blocked");
    expect(step({ unopened: true, needs: ["checks", "conflicts"] })).toBe("failed");
    expect(step({ unopened: true, merged: true })).toBe("archive");
  });

  it("offers nothing once any session works, asks or has its hooks off", () => {
    const idle = { status: "idle", hooksOff: false } as const;
    for (const facts of [
      {},
      { merged: true },
      { needs: ["checks"] as const },
      { unopened: true },
    ]) {
      expect(step({ ...facts, sessions: [idle] })).not.toBeNull();
      expect(step({ ...facts, sessions: [] })).not.toBeNull();
      expect(step({ ...facts, sessions: [idle, { ...idle, status: "working" }] })).toBeNull();
      expect(step({ ...facts, sessions: [idle, { ...idle, status: "needs-you" }] })).toBeNull();
      expect(step({ ...facts, sessions: [idle, { ...idle, hooksOff: true }] })).toBeNull();
      expect(step({ ...facts, sessions: [{ status: "stopped", hooksOff: true }] })).not.toBeNull();
    }
  });

  it("offers a nested worktree with no session of its own only what failed or blocks", () => {
    expect(step({ nestedAlone: true, needs: ["checks"] })).toBe("failed");
    expect(step({ nestedAlone: true, needs: ["review"] })).toBe("blocked");
    expect(step({ nestedAlone: true, merged: true })).toBeNull();
    expect(step({ nestedAlone: true, unopened: true })).toBeNull();
    expect(step({ nestedAlone: true })).toBeNull();
  });

  it("offers Archive only for a workspace of its own that holds no other, and ends there", () => {
    const merged = { merged: true, unopened: true, needs: ["checks"] as const };
    expect(step(merged)).toBe("archive");
    expect(step({ ...merged, archivable: false })).toBeNull();
    expect(step({ ...merged, holds: true })).toBeNull();
    expect(step({ ...merged, current: false })).toBeNull();
  });

  it("rests no step on a pull request answer that is not current", () => {
    expect(step({ current: false })).toBeNull();
    expect(step({ current: false, needs: ["checks"] })).toBeNull();
    expect(step({ current: false, needs: ["review"] })).toBeNull();
    expect(step({ current: false, unopened: true })).toBe("review");
    expect(step({ answered: false, unopened: true })).toBeNull();
  });

  it("holds back Merge on GitHub while any one condition is unmet or unknown", () => {
    expect(step({ clear: false })).toBeNull();
    expect(step({ unopened: null })).toBeNull();
    expect(step({ unreadable: true })).toBeNull();
    expect(step({ whole: false })).toBeNull();
    for (const count of [null, 1]) {
      expect(step({ uncommitted: count })).toBeNull();
      expect(step({ unpushed: count })).toBeNull();
    }
    for (const other of [null, "b".repeat(40)]) {
      expect(step({ head: other })).toBeNull();
      expect(step({ headOid: other })).toBeNull();
    }
    expect(step({ head: null, headOid: null })).toBeNull();
  });

  it("offers nothing while the list and the sidebar name different branches", () => {
    expect(step({ agreed: false, unopened: true })).toBeNull();
  });
});

describe("countSince", () => {
  it("knows a count only when its read started after the list was read", () => {
    expect(countSince(0, 20, 10)).toBe(0);
    expect(countSince(0, 9, 10)).toBeNull();
    for (const unknown of [null, undefined]) expect(countSince(0, unknown, 10)).toBeNull();
    expect(countSince(0, 20, undefined)).toBeNull();
  });
});

describe("pullRequestFacts", () => {
  const found: PullRequestFound = {
    kind: "found",
    number: 12,
    url: "https://github.com/acme/repo/pull/12",
    host: "github.com",
    state: "open",
    base: "main",
    head: "alpha",
    crossRepository: false,
    mergeable: "mergeable",
    mergeState: "clean",
    review: "none",
    reviewers: [],
    counts: { failed: 0, pending: 0, passed: 1, total: 1 },
    needs: ["review"],
    headOid: head,
    checks: [],
    detail: null,
    branch: "alpha",
  };
  const entry: PullRequestEntry = { answer: found, last: found, branch: "alpha" };
  const kept: PullRequestEntry = { ...entry, answer: { kind: "unavailable", reason: "offline" } };

  it("takes an answer as current only when it is the latest one and for this branch", () => {
    expect(pullRequestFacts(entry, "alpha")).toMatchObject({ current: true, clear: true });
    expect(pullRequestFacts(kept, "alpha")).toMatchObject({ current: false, answered: true });
    for (const branch of ["beta", null]) {
      expect(pullRequestFacts(entry, branch)).toMatchObject({
        current: false,
        needs: [],
        clear: false,
      });
    }
    expect(pullRequestFacts({ ...entry, branch: null }, null).current).toBe(false);
  });

  it("keeps a merged pull request merged while a newer answer is missing", () => {
    const merged: PullRequestFound = { ...found, state: "merged", needs: [] };
    expect(pullRequestFacts({ ...kept, last: merged }, "alpha")).toMatchObject({
      merged: true,
      current: false,
    });
    expect(pullRequestFacts({ ...kept, last: merged }, "beta").merged).toBe(false);
  });

  it("is never clear without an https address to open", () => {
    const answer: PullRequestFound = { ...found, url: "http://github.com/acme/repo/pull/12" };
    expect(pullRequestFacts({ ...entry, answer, last: answer }, "alpha").clear).toBe(false);
  });

  it("reads nothing before the first answer", () => {
    expect(pullRequestFacts(undefined, "alpha")).toMatchObject({ answered: false, current: false });
  });
});
