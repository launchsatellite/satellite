import { describe, expect, it } from "vitest";
import { defaultHue, glyphCells, glyphSide, projectHues } from "./project-glyph.ts";

const names = ["satellite", "pophatch-frontend-v2", "a", "", "café", "репо", "🛰️ orbit", "Home"];

function grid(name: string, seed: number): boolean[][] {
  const rows = Array.from({ length: glyphSide }, () => Array<boolean>(glyphSide).fill(false));
  for (const [x, y] of glyphCells(name, seed)) {
    const row = rows[y];
    if (row !== undefined) row[x] = true;
  }
  return rows;
}

describe("project glyph", () => {
  it("draws the same glyph for a name and seed every time", () => {
    for (const name of names) {
      for (const seed of [0, 1, 7, 999_999]) {
        expect(glyphCells(name, seed)).toEqual(glyphCells(name, seed));
      }
    }
  });

  it("mirrors every glyph around its middle column inside the five by five grid", () => {
    for (const name of names) {
      for (let seed = 0; seed < 50; seed += 1) {
        const rows = grid(name, seed);
        for (const row of rows) expect(row).toEqual([...row].reverse());
        for (const [x, y] of glyphCells(name, seed)) {
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThan(glyphSide);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y).toBeLessThan(glyphSide);
        }
      }
    }
  });

  it("never draws fewer than four source cells, so no project gets a near empty tile", () => {
    for (const name of names) {
      for (let seed = 0; seed < 200; seed += 1) {
        const sources = glyphCells(name, seed).filter(([x]) => x < 3);
        expect(sources.length).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it("gives different seeds of one name different glyphs, so Show others offers a choice", () => {
    const shown = new Set(
      Array.from({ length: 6 }, (_, seed) => JSON.stringify(glyphCells("satellite", seed))),
    );
    expect(shown.size).toBeGreaterThan(3);
  });

  it("draws what the approved design draws, retrying 101 seeds on when too few cells", () => {
    expect(glyphCells("satellite", 0)).toEqual([
      [1, 0],
      [3, 0],
      [0, 1],
      [4, 1],
      [2, 1],
      [0, 2],
      [4, 2],
      [1, 2],
      [3, 2],
      [1, 3],
      [3, 3],
      [2, 3],
      [1, 4],
      [3, 4],
    ]);
    expect(glyphCells("a", 32)).toEqual([
      [1, 0],
      [3, 0],
      [1, 1],
      [3, 1],
      [0, 3],
      [4, 3],
      [2, 3],
      [1, 4],
      [3, 4],
      [2, 4],
    ]);
  });

  it("picks one of the seven hues from the name alone", () => {
    for (const name of names) {
      expect(projectHues).toContain(defaultHue(name));
      expect(defaultHue(name)).toBe(defaultHue(name));
    }
    expect(new Set(names.map(defaultHue)).size).toBeGreaterThan(2);
  });
});
