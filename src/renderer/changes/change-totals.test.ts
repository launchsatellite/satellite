import { describe, expect, it } from "vitest";
import type { ChangedFile, ChangesList } from "../../shared/bridge-contract.ts";
import { changeTotals, hasChanges } from "./change-totals.ts";

type Files = Extract<ChangesList["changes"], { kind: "files" }>;

function file(change: Partial<ChangedFile> = {}): ChangedFile {
  return {
    path: "a.ts",
    from: null,
    letter: "M",
    tracked: true,
    kind: "text",
    added: 3,
    removed: 1,
    stamp: "1",
    stamped: true,
    ...change,
  };
}

function listOf(changes: ChangesList["changes"]): ChangesList {
  return {
    branch: "alpha",
    head: null,
    readAt: 0,
    base: "main",
    ahead: 0,
    behind: 0,
    conflict: null,
    commits: null,
    changes,
  };
}

function files(listed: ChangedFile[], change: Partial<Files> = {}): ChangesList {
  return listOf({
    kind: "files",
    files: listed,
    more: 0,
    longPaths: 0,
    untrackedLeftOut: false,
    ...change,
  });
}

const cut: Partial<Files>[] = [{ more: 1 }, { longPaths: 1 }, { untrackedLeftOut: true }];

describe("changeTotals", () => {
  it("adds up text files and counts none for the rest", () => {
    const rest = (["binary", "submodule", "repository"] as const).map((kind) =>
      file({ kind, added: null, removed: null }),
    );
    expect(changeTotals(files([file(), file({ added: 4, removed: 0 }), ...rest]))).toEqual({
      added: 7,
      removed: 1,
    });
    expect(changeTotals(files([]))).toEqual({ added: 0, removed: 0 });
  });

  it("gives no total for a list it does not know in full", () => {
    expect(changeTotals(undefined)).toBeNull();
    expect(changeTotals(listOf({ kind: "unavailable", reason: "failed" }))).toBeNull();
    expect(changeTotals(files([file(), file({ added: null })]))).toBeNull();
    for (const change of cut) expect(changeTotals(files([file()], change))).toBeNull();
  });
});

describe("hasChanges", () => {
  const empty = { list: files([]), error: null };
  const unknown = { list: undefined, error: null };

  it("says no only when both lists are whole and empty", () => {
    expect(hasChanges(empty, empty)).toBe(false);
    expect(hasChanges(empty, unknown)).toBeUndefined();
    expect(hasChanges(unknown, empty)).toBeUndefined();
    expect(hasChanges(empty, { list: files([file()]), error: null })).toBe(true);
    for (const change of cut) {
      expect(hasChanges({ list: files([], change), error: null }, empty)).toBe(true);
    }
  });

  it("lets Uncommitted alone decide only where main is the base", () => {
    const unavailable = (reason: "main-workspace" | "no-base" | "failed" | "no-commits") => ({
      list: listOf({ kind: "unavailable", reason }),
      error: null,
    });
    expect(hasChanges(unavailable("main-workspace"), empty)).toBe(false);
    for (const reason of ["no-base", "failed", "no-commits"] as const) {
      expect(hasChanges(unavailable(reason), empty)).toBe(true);
    }
  });

  it("never hides changes behind a read that failed over an empty list", () => {
    expect(hasChanges({ list: files([]), error: "It failed." }, empty)).toBe(true);
    expect(hasChanges(empty, { list: undefined, error: "It failed." })).toBe(true);
  });
});
