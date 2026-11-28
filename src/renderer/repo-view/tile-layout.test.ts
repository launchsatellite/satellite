import { describe, expect, it } from "vitest";
import { gridTracks, stripOrder, tileLayout, tilePlace, type TileLayout } from "./tile-layout.ts";

const cell = { width: 7.25, height: 14 };
const chrome = { width: 32, height: 48 };
const wide = { width: 1280, height: 830 };
const narrow = { width: 780, height: 830 };

describe("tileLayout", () => {
  it("lays four tiles two by two only while each keeps 64 columns and 24 rows", () => {
    expect(tileLayout(4, wide, cell, chrome, false)).toEqual({
      kind: "grid",
      columns: 2,
      rows: 2,
    });
    expect(tileLayout(4, { width: 1280, height: 760 }, cell, chrome, false)).toEqual({
      kind: "focus",
    });
  });

  it("falls back to Focus when two tiles side by side would go under 64 columns", () => {
    expect(tileLayout(2, wide, cell, chrome, false)).toEqual({ kind: "grid", columns: 2, rows: 1 });
    expect(tileLayout(2, narrow, cell, chrome, false)).toEqual({ kind: "focus" });
  });

  it("tries three side by side before two by two", () => {
    expect(tileLayout(3, { width: 1600, height: 500 }, cell, chrome, false)).toEqual({
      kind: "grid",
      columns: 3,
      rows: 1,
    });
    expect(tileLayout(3, wide, cell, chrome, false)).toEqual({ kind: "grid", columns: 2, rows: 2 });
  });

  it("gives five or more tiles Focus however much room there is", () => {
    expect(tileLayout(5, { width: 4000, height: 4000 }, cell, chrome, false)).toEqual({
      kind: "focus",
    });
  });

  it("fills the centre with one tile or when the focused tile is filled", () => {
    expect(tileLayout(1, narrow, cell, chrome, false)).toEqual({ kind: "fill" });
    expect(tileLayout(4, wide, cell, chrome, true)).toEqual({ kind: "fill" });
  });
});

describe("tilePlace", () => {
  it("places grid tiles row by row and only the focused tile on the stage otherwise", () => {
    const grid: TileLayout = { kind: "grid", columns: 2, rows: 2 };
    expect([0, 1, 2, 3].map((index) => tilePlace(grid, index, 0))).toEqual([
      { column: 1, row: 1 },
      { column: 2, row: 1 },
      { column: 1, row: 2 },
      { column: 2, row: 2 },
    ]);
    expect([0, 1, 2].map((index) => tilePlace({ kind: "focus" }, index, 1))).toEqual([
      null,
      { column: 1, row: 1 },
      null,
    ]);
  });

  it("keeps the strip at 230 pixels beside the stage", () => {
    expect(gridTracks({ kind: "focus" }).columns).toBe("minmax(0,1fr) 230px");
  });
});

describe("stripOrder", () => {
  it("lists the tiles that need you first, oldest need first, and leaves out the stage", () => {
    const tiles = [
      { key: "a", needsSince: null },
      { key: "b", needsSince: 9 },
      { key: "c", needsSince: null },
      { key: "d", needsSince: 3 },
    ];
    const order = stripOrder(tiles, tiles[2], (tile) => tile.needsSince);
    expect(order.map((tile) => tile.key)).toEqual(["d", "b", "a"]);
  });
});
