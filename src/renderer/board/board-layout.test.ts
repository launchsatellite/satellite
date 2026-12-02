import { describe, expect, it } from "vitest";
import {
  boardKeys,
  dividerRects,
  drawsAgent,
  dropArea,
  dropAt,
  stripBox,
  dropped,
  evenBoard,
  heldSize,
  keptBoard,
  pairSizes,
  placedBeside,
  resized,
  sharedEvenly,
  swappedIn,
  takenOff,
  tileRects,
  type Board,
} from "./board-layout.ts";

const cell = { width: 7.25, height: 14 };
const area = { width: 1100, height: 780 };
const keys = (count: number) => Array.from({ length: count }, (_, at) => `s${String(at + 1)}`);
const shape = (board: Board) => board.map((column) => column.tiles.length);

describe("evenBoard", () => {
  it("keeps every session once, in place order, whatever the count", () => {
    for (const count of [1, 2, 3, 5, 8, 12, 17]) {
      expect(boardKeys(evenBoard(keys(count), area, cell))).toEqual(keys(count));
    }
  });

  it("picks the columns that give tiles a terminal's shape", () => {
    expect(shape(evenBoard(keys(3), area, cell))).toEqual([2, 1]);
    expect(shape(evenBoard(keys(8), area, cell))).toEqual([3, 3, 2]);
    expect(shape(evenBoard(keys(12), area, cell))).toEqual([4, 4, 4]);
    expect(shape(evenBoard(keys(3), { width: 2400, height: 500 }, cell))).toEqual([1, 1, 1]);
  });
});

describe("rectangles", () => {
  it("fills the area with 6px between tiles and dividers exactly in the gaps", () => {
    const board = evenBoard(keys(4), area, cell);
    const rects = tileRects(board, area);
    const right = Math.max(...rects.map((rect) => rect.x + rect.width));
    const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
    expect(right).toBeCloseTo(area.width);
    expect(bottom).toBeCloseTo(area.height);
    const [column] = dividerRects(board, area);
    const left = rects.find((rect) => rect.x === 0);
    expect(column?.x).toBeCloseTo(left?.width ?? 0);
    expect(column?.width).toBe(6);
  });
});

describe("resized", () => {
  const board = evenBoard(keys(4), area, cell);
  const divider = { kind: "column", index: 0 } as const;

  it("moves room between the two neighbours only", () => {
    const sizes = pairSizes(board, divider, area);
    const after = pairSizes(resized(board, divider, sizes, 100), divider, area);
    expect(after[0]).toBeCloseTo(sizes[0] + 100);
    expect(after[1]).toBeCloseTo(sizes[1] - 100);
  });

  it("never takes a tile under 160 by 96", () => {
    const sizes = pairSizes(board, divider, area);
    const after = pairSizes(resized(board, divider, sizes, 5000), divider, area);
    expect(after[1]).toBeCloseTo(160);
    const row = { kind: "row", column: 0, index: 0 } as const;
    const rows = pairSizes(board, row, area);
    expect(pairSizes(resized(board, row, rows, -5000), row, area)[0]).toBeCloseTo(96);
  });

  it("shares a divider's room evenly again", () => {
    const sizes = pairSizes(board, divider, area);
    const evened = sharedEvenly(resized(board, divider, sizes, 120), divider);
    const after = pairSizes(evened, divider, area);
    expect(after[0]).toBeCloseTo(after[1]);
  });
});

describe("moving tiles", () => {
  const board = evenBoard(keys(4), area, cell);

  it("swaps a strip session into the focused place and the tile goes to the strip", () => {
    expect(boardKeys(swappedIn(board, "s9", "s2"))).toEqual(["s1", "s9", "s3", "s4"]);
  });

  it("swaps two tiles that are both on the board", () => {
    expect(boardKeys(swappedIn(board, "s4", "s1"))).toEqual(["s4", "s2", "s3", "s1"]);
  });

  it("adds a column when nothing on the board has focus", () => {
    expect(boardKeys(swappedIn([], "s1", undefined))).toEqual(["s1"]);
  });

  it("drops a tile and an emptied column, keeping the rest in place", () => {
    const one = takenOff(takenOff(board, "s3"), "s4");
    expect(boardKeys(one)).toEqual(["s1", "s2"]);
    expect(one).toHaveLength(1);
  });

  it("keeps the same board when every session still lives", () => {
    expect(keptBoard(board, new Set(keys(6)))).toBe(board);
    expect(boardKeys(keptBoard(board, new Set(["s2", "s4"])))).toEqual(["s2", "s4"]);
  });
});

describe("heldSize", () => {
  it("tells a tile too small to draw its agent", () => {
    const chrome = { width: 32, height: 48 };
    expect(drawsAgent(heldSize({ width: 300, height: 200 }, cell, chrome))).toBe(true);
    expect(drawsAgent(heldSize({ width: 240, height: 200 }, cell, chrome))).toBe(false);
    expect(drawsAgent(heldSize({ width: 300, height: 150 }, cell, chrome))).toBe(false);
  });
});

describe("dragging tiles", () => {
  const board = evenBoard(keys(4), area, cell);
  const rects = tileRects(board, area);
  const at = (key: string) => {
    const rect = rects.find((one) => one.key === key);
    if (rect === undefined) throw new Error(`no tile ${key}`);
    return rect;
  };

  it("puts a tile beside, above or below another and halves its room", () => {
    const right = placedBeside(board, "s9", "s1", "right");
    expect(shape(right)).toEqual([2, 1, 2]);
    expect(right[0]?.share).toBeCloseTo(0.5);
    expect(boardKeys(placedBeside(board, "s4", "s1", "top"))).toEqual(["s4", "s1", "s2", "s3"]);
    const below = placedBeside(board, "s1", "s3", "bottom");
    expect(boardKeys(below)).toEqual(["s2", "s3", "s1", "s4"]);
    expect(shape(below)).toEqual([1, 3]);
  });

  it("reads the drop from where the pointer is", () => {
    const one = at("s1");
    const middle = { x: one.x + one.width / 2, y: one.y + one.height / 2 };
    expect(dropAt(board, area, middle, "s2", undefined)).toEqual({ kind: "swap", key: "s1" });
    expect(dropAt(board, area, { x: one.x + 4, y: middle.y }, "s9", undefined)).toEqual({
      kind: "beside",
      key: "s1",
      side: "left",
    });
    expect(dropAt(board, area, middle, "s1", undefined)).toBeUndefined();
    const shown = stripBox(area, true);
    expect(dropAt(board, area, { x: 1200, y: 10 }, "s1", shown)).toEqual({ kind: "strip" });
    expect(dropAt(board, area, { x: 1200, y: 10 }, "s9", shown)).toBeUndefined();
    expect(dropAt(board, area, { x: 1200, y: -40 }, "s1", shown)).toBeUndefined();
    expect(dropAt(board, area, { x: 1400, y: 10 }, "s1", shown)).toBeUndefined();
  });

  it("keeps the rightmost tiles whole while the strip is empty", () => {
    const empty = stripBox(area, false);
    expect(empty).toBeDefined();
    const corner = { x: area.width - 20, y: area.height - 20 };
    expect(dropAt(board, area, corner, "s1", empty)).toEqual({ kind: "strip" });
    const last = rects.at(-1);
    if (last === undefined) return;
    const middle = { x: last.x + last.width / 2, y: last.y + last.height * 0.4 };
    expect(dropAt(board, area, middle, "s1", empty)).toEqual({ kind: "swap", key: last.key });
    expect(stripBox({ width: 400, height: 780 }, false)).toBeUndefined();
  });

  it("only splits when every tile keeps 160 by 96", () => {
    const small = { width: 500, height: 180 };
    const two = evenBoard(["s1", "s2"], small, cell);
    const first = tileRects(two, small)[0];
    expect(first).toBeDefined();
    if (first === undefined) return;
    const edge = { x: first.x + 4, y: first.y + first.height / 2 };
    expect(dropAt(two, small, edge, "s9", undefined)).toEqual({ kind: "swap", key: "s1" });
  });

  it("previews exactly the room the drop takes", () => {
    const wide = { width: 2400, height: 500 };
    const three = evenBoard(["s1", "s2", "s3"], wide, cell);
    const drop = { kind: "beside", key: "s1", side: "left" } as const;
    const landed = tileRects(dropped(three, "s3", drop), wide).find((rect) => rect.key === "s3");
    expect(landed?.width).toBeGreaterThan(wide.width / 6);
    expect(dropArea(three, "s3", drop, wide)).toEqual(landed);
  });

  it("drops onto the board as read", () => {
    expect(boardKeys(dropped(board, "s2", { kind: "strip" }))).toEqual(["s1", "s3", "s4"]);
    expect(boardKeys(dropped(board, "s2", { kind: "swap", key: "s3" }))).toEqual([
      "s1",
      "s3",
      "s2",
      "s4",
    ]);
  });
});
