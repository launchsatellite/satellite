import { describe, expect, it } from "vitest";
import { filesWithin, placesOf } from "./stack-places.ts";

const tops = placesOf([100, 50, 200]);

describe("the files a stretch of the scroll covers", () => {
  it("leaves out a file that ends where the stretch starts and one that starts where it ends", () => {
    expect(filesWithin(tops, 100, 150)).toEqual({ from: 1, to: 2 });
  });

  it("takes a file the stretch only touches by a pixel", () => {
    expect(filesWithin(tops, 99, 151)).toEqual({ from: 0, to: 3 });
  });

  it("stays inside the list past either end and with no files", () => {
    expect(filesWithin(tops, -500, 10_000)).toEqual({ from: 0, to: 3 });
    expect(filesWithin(tops, 350, 900)).toEqual({ from: 3, to: 3 });
    expect(filesWithin(placesOf([]), 0, 900)).toEqual({ from: 0, to: 0 });
  });
});
