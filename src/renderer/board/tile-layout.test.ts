import { describe, expect, it } from "vitest";
import { stripOrder } from "./tile-layout.ts";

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
