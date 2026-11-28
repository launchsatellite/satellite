export interface Size {
  width: number;
  height: number;
}

export interface Placement {
  column: number;
  row: number;
}

export type TileLayout =
  { kind: "grid"; columns: number; rows: number } | { kind: "focus" } | { kind: "fill" };

const leastColumns = 64;
const leastRows = 24;
const stripWidth = 230;
export const tileGap = 6;

const shapes: Record<number, readonly (readonly [number, number])[]> = {
  1: [[1, 1]],
  2: [[2, 1]],
  3: [
    [3, 1],
    [2, 2],
  ],
  4: [[2, 2]],
};

function keepsRoom(columns: number, rows: number, area: Size, cell: Size, chrome: Size): boolean {
  const width = (area.width - tileGap * (columns - 1)) / columns - chrome.width;
  const height = (area.height - tileGap * (rows - 1)) / rows - chrome.height;
  return width >= leastColumns * cell.width && height >= leastRows * cell.height;
}

export function tileLayout(
  count: number,
  area: Size,
  cell: Size,
  chrome: Size,
  filled: boolean,
): TileLayout {
  if (filled || count === 1) return { kind: "fill" };
  const fits = (shapes[count] ?? []).find(([columns, rows]) =>
    keepsRoom(columns, rows, area, cell, chrome),
  );
  return fits === undefined ? { kind: "focus" } : { kind: "grid", columns: fits[0], rows: fits[1] };
}

export function tilePlace(layout: TileLayout, index: number, focused: number): Placement | null {
  if (layout.kind !== "grid") return index === focused ? { column: 1, row: 1 } : null;
  return { column: (index % layout.columns) + 1, row: Math.floor(index / layout.columns) + 1 };
}

export function gridTracks(layout: TileLayout): { columns: string; rows: string } {
  const share = "minmax(0,1fr)";
  if (layout.kind === "focus") return { columns: `${share} ${String(stripWidth)}px`, rows: share };
  if (layout.kind === "fill") return { columns: share, rows: share };
  return {
    columns: Array.from({ length: layout.columns }, () => share).join(" "),
    rows: Array.from({ length: layout.rows }, () => share).join(" "),
  };
}

export function stripOrder<Tile>(
  tiles: readonly Tile[],
  focused: Tile | undefined,
  needsSince: (tile: Tile) => number | null,
): Tile[] {
  const others = tiles.filter((tile) => tile !== focused);
  const asking = others
    .filter((tile) => needsSince(tile) !== null)
    .sort((a, b) => (needsSince(a) ?? 0) - (needsSince(b) ?? 0));
  return [...asking, ...others.filter((tile) => needsSince(tile) === null)];
}
