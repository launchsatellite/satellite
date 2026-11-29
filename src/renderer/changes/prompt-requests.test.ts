import { describe, expect, it } from "vitest";
import { conflictRequest } from "./prompt-requests.ts";

const fallback = "Update this branch from the base branch and resolve the conflicts.";

describe("conflictRequest", () => {
  it("asks to update from a base named by Satellite's words only", () => {
    expect(conflictRequest("origin/main")).toBe(
      "Update this branch from origin/main and resolve the conflicts.",
    );
    for (const base of [
      "a\u{202e}b",
      "two words",
      'quo"te',
      "back`tick",
      "it's",
      "",
      null,
      "main\u{3164}",
      "a\u{fe00}b",
    ]) {
      expect(conflictRequest(base)).toBe(fallback);
    }
  });

  it("falls back for a base that could read as a file mention and keeps a scoped branch", () => {
    for (const name of ["@/etc/passwd", "@~", "@x"]) {
      expect(conflictRequest(name)).toBe(fallback);
    }
    expect(conflictRequest("origin/@scope")).toContain("from origin/@scope and");
  });

  it("never types a mention for any base built from the characters that can make one", () => {
    const mentionLike = /(?<![\p{L}\p{N}/])@/u;
    const alphabet = [
      "@",
      "/",
      " ",
      '"',
      "'",
      "`",
      "~",
      "a",
      "1",
      ".",
      "\\",
      "\t",
      "(",
      "[",
      "{",
      "<",
      ",",
      "=",
      ":",
      ";",
      "\u201c",
    ];
    let seed = 7;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed;
    };
    for (let round = 0; round < 5000; round += 1) {
      const length = 1 + (next() % 8);
      const name = Array.from({ length }, () => alphabet[next() % alphabet.length]).join("");
      expect(mentionLike.test(conflictRequest(name)), JSON.stringify(name)).toBe(false);
    }
  });
});
