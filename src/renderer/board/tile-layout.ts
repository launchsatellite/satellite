export interface Size {
  width: number;
  height: number;
}

export const tileGap = 6;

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
