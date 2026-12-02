export type ProjectHue = (typeof projectHues)[number];
export type GlyphCell = readonly [x: number, y: number];

export const projectHues = ["sky", "teal", "mint", "amber", "rose", "sand", "steel"] as const;
export const glyphSeedLimit = 1_000_000;
export const glyphSide = 5;

const sourceColumns = 3;
const fewestCells = 4;
const retryStep = 101;

function hash(text: string): number {
  let value = 2166136261;
  for (const letter of text) {
    value ^= letter.charCodeAt(0);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
}

function cellsOf(bits: number): GlyphCell[] {
  const cells: GlyphCell[] = [];
  for (let y = 0; y < glyphSide; y += 1) {
    for (let x = 0; x < sourceColumns; x += 1) {
      if (((bits >> (y * sourceColumns + x)) & 1) === 0) continue;
      cells.push([x, y]);
      if (x < sourceColumns - 1) cells.push([glyphSide - 1 - x, y]);
    }
  }
  return cells;
}

export function glyphCells(name: string, seed: number): GlyphCell[] {
  for (let tried = seed; ; tried += retryStep) {
    const cells = cellsOf(hash(tried === 0 ? name : `${name}#${String(tried)}`));
    const sources = cells.filter(([x]) => x < sourceColumns).length;
    if (sources >= fewestCells) return cells;
  }
}

export function defaultHue(name: string): ProjectHue {
  return projectHues[hash(name) % projectHues.length] ?? "sky";
}
