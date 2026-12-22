import { describe, expect, it } from "vitest";
import { notablePath, reviewLimits, reviewPaste, type ReviewNote } from "./review-paste.ts";

const note: ReviewNote = {
  id: "1",
  view: "branch",
  base: "main",
  file: "src/app.ts",
  path: "src/app.ts",
  side: "modified",
  start: 2,
  end: 4,
  text: "Why read the token twice?",
  seen: { version: "1", text: "" },
  checked: "1",
  changed: false,
};

describe("reviewPaste", () => {
  it("names the path, the lines and the side of a range with the words indented under it", () => {
    expect(reviewPaste([note], null)).toBe(
      "Review notes on the changes in this folder.\n\n1. src/app.ts, lines 2 to 4, after the change\n   Why read the token twice?",
    );
  });

  it("says so beside a note whose file changed since", () => {
    expect(reviewPaste([{ ...note, changed: true }], null)).toContain(
      "after the change. The file changed since this note.\n   Why",
    );
  });

  it("names one line and the base for a removed line in the Branch view", () => {
    const removed = { ...note, path: "old.txt", side: "original", start: 7, end: 7 } as const;
    expect(reviewPaste([removed], null)).toContain(
      "1. old.txt, line 7, before the change, as on main\n",
    );
  });

  it("names the last commit for the base side in the Uncommitted view", () => {
    const removed = { ...note, view: "uncommitted", side: "original", base: null } as const;
    expect(reviewPaste([removed], null)).toContain("before the change, as in the last commit\n");
  });

  it("numbers notes in order and indents every line of a note, dropping control characters", () => {
    const second = { ...note, id: "2", path: "b.ts", text: "first\n\u{1b}[201~second\r\nthird  " };
    expect(reviewPaste([note, second], null)).toContain(
      "\n\n2. b.ts, lines 2 to 4, after the change\n   first\n   [201~second\n   third",
    );
  });

  it("names another folder and its branch so a lead elsewhere finds the files", () => {
    const text = reviewPaste([note], {
      folder: "/Users/<name>/.satellite/w/alpha",
      branch: "alpha",
    });
    expect(text.split("\n")[0]).toBe(
      "Review notes on the changes in the worktree at /Users/<name>/.satellite/w/alpha, branch alpha. Paths are relative to it.",
    );
  });

  it("writes out hidden characters in a branch and leaves out a path that holds them", () => {
    const hidden = { ...note, path: "report\u{202e}txt.md" };
    const text = reviewPaste([hidden, note], { folder: "/w", branch: "a\u{200b}b" });
    expect(text).toContain("branch a[U+200B]b.");
    expect(text).not.toContain("report");
    expect(notablePath(hidden.path)).toBe(false);
  });

  it("caps the number of notes", () => {
    const many = Array.from({ length: reviewLimits.notes + 5 }, (_, index) => ({
      ...note,
      id: String(index),
    }));
    const text = reviewPaste(many, null);
    expect(text).toContain(`${String(reviewLimits.notes)}. src/app.ts`);
    expect(text).not.toContain(`${String(reviewLimits.notes + 1)}. src/app.ts`);
  });
});
