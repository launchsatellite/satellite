import { describe, expect, it } from "vitest";
import { answersQuestion, declinesQuestion, interruptsTurn } from "./heard-keys.ts";

describe("answersQuestion", () => {
  it("takes Enter, a digit or Shift+Tab pressed alone as an answer", () => {
    expect(["\r", "1", "3", "\u001b[Z"].map(answersQuestion)).toEqual([true, true, true, true]);
  });

  it("takes no click as a key answer", () => {
    expect(answersQuestion("\u001b[<0;41;11m")).toBe(false);
  });

  it("takes no Escape, arrow, letter, paste or typed text as an answer", () => {
    expect(
      ["\u001b", "\u001b[B", "y", "12", "\u001b[200~1\u001b[201~", "fix it\r", ""].map(
        answersQuestion,
      ),
    ).toEqual([false, false, false, false, false, false, false]);
  });
});

describe("declinesQuestion and interruptsTurn", () => {
  it("takes Escape alone as a decline, and Escape or Ctrl+C alone as an interrupt", () => {
    const keys = ["\u001b", "\u0003", "\r", "\u001b[A", "\u001b\r", "x"];
    expect(keys.map(declinesQuestion)).toEqual([true, false, false, false, false, false]);
    expect(keys.map(interruptsTurn)).toEqual([true, true, false, false, false, false]);
  });
});
