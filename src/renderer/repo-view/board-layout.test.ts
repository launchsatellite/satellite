import { describe, expect, it } from "vitest";
import {
  boardKeys,
  dividerRects,
  drawsAgent,
  evenBoard,
  heldSize,
  keptBoard,
  pairSizes,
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
