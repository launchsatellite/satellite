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
    expect(reviewStep(press("с", "KeyC"))).toEqual({ unit: "note" });
  });

  it("leaves every held modifier, a composition and other letters alone", () => {
    for (const held of ["metaKey", "ctrlKey", "altKey", "shiftKey", "isComposing"] as const) {
      expect(reviewStep(press("j", "KeyJ", { [held]: true }))).toBeUndefined();
    }
    expect(reviewStep(press("x", "KeyJ"))).toBeUndefined();
    expect(reviewStep(press("ArrowDown", "ArrowDown"))).toBeUndefined();
  });
});

describe("fileAfter", () => {
  const listed = (...paths: string[]) => paths.map((path) => ({ path }));
  const files = listed("a", "b", "c");

  it("stops at both ends and starts at the focused row or the first", () => {
    expect(fileAfter(files, "c", undefined, 1)).toBe(2);
    expect(fileAfter(files, "a", undefined, -1)).toBe(0);
    expect(fileAfter(files, undefined, "b", 1)).toBe(1);
    expect(fileAfter(files, undefined, undefined, -1)).toBe(0);
    expect(fileAfter([], "a", undefined, 1)).toBe(0);
  });

  it("steps to the nearest files around one that left, whatever else came or went", () => {
    expect(fileAfter(listed("b", "d", "e"), "c", undefined, 1)).toBe(1);
    expect(fileAfter(listed("b", "d", "e"), "c", undefined, -1)).toBe(0);
    expect(fileAfter(listed("d", "e", "f"), "a", undefined, 1)).toBe(0);
    expect(fileAfter(listed("a", "f", "h", "z"), "g", undefined, 1)).toBe(2);
    expect(fileAfter(listed("a", "f", "h", "z"), "g", undefined, -1)).toBe(1);
  });

  it("walks the rows in the order they are grouped, from an open file that left too", () => {
    const rows = ["z.md", "src-old/b", "src/a", "src/z", "src/lib/c", "src/lib/deep/d"];
    const grouped = listed(...rows);
    rows.slice(1).forEach((path, index) => {
      expect(fileAfter(grouped, rows[index], undefined, 1)).toBe(index + 1);
      expect(fileAfter(grouped, path, undefined, -1)).toBe(index);
    });
    const moved = listed("new.md", "src/a", "src/y", "src/lib/b", "src/lib/c");
    expect(fileAfter(moved, "src/z", undefined, 1)).toBe(3);
    expect(fileAfter(moved, "src/z", undefined, -1)).toBe(2);
    expect(fileAfter(moved, "z.md", undefined, 1)).toBe(1);
    expect(fileAfter(moved, "z.md", undefined, -1)).toBe(0);
  });
});
