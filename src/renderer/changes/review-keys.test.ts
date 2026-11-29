import { describe, expect, it } from "vitest";
import type { KeyPress } from "../commands/shortcuts.ts";
import { fileAfter, reviewStep } from "./review-keys.ts";

const press = (key: string, code: string, held: Partial<KeyPress> = {}): KeyPress => ({
  key,
  code,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  isComposing: false,
  ...held,
});

describe("reviewStep", () => {
  it("reads the letter a Latin layout types, wherever its key sits", () => {
    expect(reviewStep(press("j", "KeyC"))).toEqual({ unit: "file", direction: 1 });
    expect(reviewStep(press("K", "KeyK"))).toEqual({ unit: "file", direction: -1 });
    expect(reviewStep(press("n", "KeyN"))).toEqual({ unit: "change", direction: 1 });
    expect(reviewStep(press("p", "KeyR"))).toEqual({ unit: "change", direction: -1 });
  });

  it("reads the physical key on a layout of another script", () => {
    expect(reviewStep(press("о", "KeyJ"))).toEqual({ unit: "file", direction: 1 });
  });

  it("leaves every held modifier, a composition and other letters alone", () => {
    for (const held of ["metaKey", "ctrlKey", "altKey", "shiftKey", "isComposing"] as const) {
      expect(reviewStep(press("j", "KeyJ", { [held]: true }))).toBeUndefined();
    }
    expect(reviewStep(press("c", "KeyJ"))).toBeUndefined();
    expect(reviewStep(press("ArrowDown", "ArrowDown"))).toBeUndefined();
  });
});

describe("fileAfter", () => {
  const files = [{ path: "a" }, { path: "b" }, { path: "c" }];

  it("stops at both ends and starts at the focused row or the first", () => {
    expect(fileAfter(files, { path: "c", index: 2 }, undefined, 1)).toBe(2);
    expect(fileAfter(files, { path: "a", index: 0 }, undefined, -1)).toBe(0);
    expect(fileAfter(files, undefined, "b", 1)).toBe(1);
    expect(fileAfter(files, undefined, undefined, -1)).toBe(0);
  });

  it("steps to the neighbours of a file that left the list", () => {
    expect(fileAfter(files, { path: "gone", index: 1 }, undefined, 1)).toBe(1);
    expect(fileAfter(files, { path: "gone", index: 1 }, undefined, -1)).toBe(0);
    expect(fileAfter(files, { path: "gone", index: 3 }, undefined, 1)).toBe(2);
  });
});
