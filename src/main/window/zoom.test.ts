import { describe, expect, it } from "vitest";
import { keptZoomLevel, zoomLevelAfter } from "./zoom.ts";

describe("the zoom level", () => {
  it("brings a level from outside the limits or between two steps back", () => {
    expect([-7.6, -0.5, 0.3, 2, 8.8].map(keptZoomLevel)).toEqual([-0.5, -0.5, 0.5, 2, 2]);
  });

  it("steps from a level outside the limits as from the nearest one", () => {
    expect(keptZoomLevel(zoomLevelAfter(8.8, "out"))).toBe(1.5);
    expect(keptZoomLevel(zoomLevelAfter(2, "in"))).toBe(2);
    expect(keptZoomLevel(zoomLevelAfter(8.8, "actual"))).toBe(0);
  });
});
