import { describe, expect, it } from "vitest";
import { changeAnchors, stepChange } from "./change-steps.ts";

const anchors = [3, 40, 78];

describe("changeAnchors", () => {
  it("anchors a removal on the line after it, inside the file", () => {
    expect(
      changeAnchors(
        [
          { start: 0, end: 0 },
          { start: 5, end: 7 },
          { start: 12, end: 0 },
        ],
        12,
      ),
    ).toEqual([1, 5, 12]);
  });

  it("keeps a change reachable when a removal lands on the line the next change starts", () => {
    expect(
      changeAnchors(
        [
          { start: 4, end: 0 },
          { start: 5, end: 6 },
        ],
        9,
      ),
    ).toEqual([5, 6]);
  });
});

describe("stepChange", () => {
  it("reaches the first change from a diff nobody moved in yet", () => {
    expect(stepChange(anchors, 0, 1)).toEqual({ index: 0, count: 3, line: 3 });
    expect(stepChange(anchors, 0, -1)).toEqual({ index: 0, count: 3, line: 3 });
  });

  it("moves from wherever the caret is, not from the last change it reached", () => {
    expect(stepChange(anchors, 3, 1)?.index).toBe(1);
    expect(stepChange(anchors, 60, 1)?.index).toBe(2);
    expect(stepChange(anchors, 60, -1)?.index).toBe(1);
    expect(stepChange(anchors, 42, -1)?.index).toBe(1);
  });

  it("stays on the last and the first change instead of wrapping", () => {
    expect(stepChange(anchors, 78, 1)?.index).toBe(2);
    expect(stepChange(anchors, 90, 1)?.index).toBe(2);
    expect(stepChange(anchors, 3, -1)?.index).toBe(0);
  });

  it("answers nothing for a diff with no change", () => {
    expect(stepChange([], 0, 1)).toBeNull();
  });
});
