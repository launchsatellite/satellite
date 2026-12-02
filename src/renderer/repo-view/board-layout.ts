import { tileGap, type Size } from "./tile-layout.ts";

export interface BoardTile {
  key: string;
  share: number;
}

export interface BoardColumn {
  share: number;
  tiles: readonly BoardTile[];
}

export type Board = readonly BoardColumn[];

export type Divider =
  { kind: "column"; index: number } | { kind: "row"; column: number; index: number };

export interface TileRect {
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DividerRect {
  divider: Divider;
  x: number;
  y: number;
  width: number;
  height: number;
}

export const leastTile: Size = { width: 160, height: 96 };
export const stripWidth = 230;
export const leastDrawn = { columns: 30, rows: 8 };
const roomyTerminal = { columns: 80, rows: 24 };

function spans(shares: readonly number[], length: number): { start: number; size: number }[] {
  const total = shares.reduce((sum, share) => sum + share, 0);
  const room = length - tileGap * (shares.length - 1);
  let start = 0;
  return shares.map((share) => {
    const size = (room * share) / total;
    const span = { start, size };
    start += size + tileGap;
    return span;
  });
}

function withColumn(board: Board, index: number, column: BoardColumn): Board {
  return board.map((one, at) => (at === index ? column : one));
}

function located(board: Board, key: string): { column: number; index: number } | undefined {
  for (const [column, { tiles }] of board.entries()) {
    const index = tiles.findIndex((tile) => tile.key === key);
    if (index !== -1) return { column, index };
  }
  return undefined;
}

export function boardKeys(board: Board): string[] {
  return board.flatMap((column) => column.tiles.map((tile) => tile.key));
}

export function evenBoard(keys: readonly string[], area: Size, cell: Size): Board {
  if (keys.length === 0) return [];
  const wanted = (roomyTerminal.columns * cell.width) / (roomyTerminal.rows * cell.height);
  let columns = 1;
  let best = Infinity;
  for (let count = 1; count <= keys.length; count += 1) {
    const rows = Math.ceil(keys.length / count);
    const shape = area.width / count / (area.height / rows);
    const miss = Math.abs(Math.log(shape / wanted));
    if (miss < best) {
      best = miss;
      columns = count;
    }
  }
  return Array.from({ length: columns }, (_, column) => ({
    share: 1,
    tiles: keys
      .filter((_, at) => Math.floor((at * columns) / keys.length) === column)
      .map((key) => ({ key, share: 1 })),
  }));
}

export function evenedOut(board: Board, area: Size, cell: Size): Board {
  return evenBoard(boardKeys(board), area, cell);
}

export function keptBoard(board: Board, live: ReadonlySet<string>): Board {
  const kept = board
    .map((column) => ({ ...column, tiles: column.tiles.filter((tile) => live.has(tile.key)) }))
    .filter((column) => column.tiles.length > 0);
  const same =
    kept.length === board.length &&
    kept.every((column, at) => column.tiles.length === board[at]?.tiles.length);
  return same ? board : kept;
}

export function takenOff(board: Board, key: string): Board {
  return keptBoard(board, new Set(boardKeys(board).filter((one) => one !== key)));
}

export function swappedIn(board: Board, key: string, target: string | undefined): Board {
  const to = target === undefined ? undefined : located(board, target);
  if (target === undefined || to === undefined) {
    return [...board, { share: 1, tiles: [{ key, share: 1 }] }];
  }
  const from = located(board, key);
  return board.map((column, at) => ({
    ...column,
    tiles: column.tiles.map((tile, index) => {
      if (at === to.column && index === to.index) return { ...tile, key };
      if (at === from?.column && index === from.index) {
        return { ...tile, key: target };
      }
      return tile;
    }),
  }));
}

export function tileRects(board: Board, area: Size): TileRect[] {
  const columns = spans(
    board.map((column) => column.share),
    area.width,
  );
  return board.flatMap((column, at) => {
    const across = columns[at] ?? { start: 0, size: 0 };
    const rows = spans(
      column.tiles.map((tile) => tile.share),
      area.height,
    );
    return column.tiles.map((tile, index) => {
      const down = rows[index] ?? { start: 0, size: 0 };
      return {
        key: tile.key,
        x: across.start,
        y: down.start,
        width: across.size,
        height: down.size,
      };
    });
  });
}

export function dividerRects(board: Board, area: Size): DividerRect[] {
  const columns = spans(
    board.map((column) => column.share),
    area.width,
  );
  const between = columns.slice(1).map(({ start }, index) => ({
    divider: { kind: "column", index } as const,
    x: start - tileGap,
    y: 0,
    width: tileGap,
    height: area.height,
  }));
  const within = board.flatMap((column, at) => {
    const across = columns[at] ?? { start: 0, size: 0 };
    const rows = spans(
      column.tiles.map((tile) => tile.share),
      area.height,
    );
    return rows.slice(1).map(({ start }, index) => ({
      divider: { kind: "row", column: at, index } as const,
      x: across.start,
      y: start - tileGap,
      width: across.size,
      height: tileGap,
    }));
  });
  return [...between, ...within];
}

function pairOf(board: Board, divider: Divider): readonly [number, number] | undefined {
  if (divider.kind === "column") {
    const a = board[divider.index]?.share;
    const b = board[divider.index + 1]?.share;
    return a === undefined || b === undefined ? undefined : [a, b];
  }
  const tiles = board[divider.column]?.tiles;
  const a = tiles?.[divider.index]?.share;
  const b = tiles?.[divider.index + 1]?.share;
  return a === undefined || b === undefined ? undefined : [a, b];
}

function withPair(board: Board, divider: Divider, a: number, b: number): Board {
  if (divider.kind === "column") {
    return board.map((column, at) => {
      if (at === divider.index) return { ...column, share: a };
      if (at === divider.index + 1) return { ...column, share: b };
      return column;
    });
  }
  const column = board[divider.column];
  if (column === undefined) return board;
  return withColumn(board, divider.column, {
    ...column,
    tiles: column.tiles.map((tile, at) => {
      if (at === divider.index) return { ...tile, share: a };
      if (at === divider.index + 1) return { ...tile, share: b };
      return tile;
    }),
  });
}

export function pairSizes(board: Board, divider: Divider, area: Size): readonly [number, number] {
  const lengths =
    divider.kind === "column"
      ? spans(
          board.map((column) => column.share),
          area.width,
        )
      : spans(
          (board[divider.column]?.tiles ?? []).map((tile) => tile.share),
          area.height,
        );
  return [lengths[divider.index]?.size ?? 0, lengths[divider.index + 1]?.size ?? 0];
}

export function resized(
  board: Board,
  divider: Divider,
  sizes: readonly [number, number],
  moved: number,
): Board {
  const pair = pairOf(board, divider);
  if (pair === undefined) return board;
  const least = divider.kind === "column" ? leastTile.width : leastTile.height;
  const room = sizes[0] + sizes[1];
  if (room < least * 2) return board;
  const first = Math.min(room - least, Math.max(least, sizes[0] + moved));
  const shares = pair[0] + pair[1];
  return withPair(board, divider, (shares * first) / room, (shares * (room - first)) / room);
}

export function sharedEvenly(board: Board, divider: Divider): Board {
  const pair = pairOf(board, divider);
  if (pair === undefined) return board;
  const half = (pair[0] + pair[1]) / 2;
  return withPair(board, divider, half, half);
}

export function heldSize(rect: Size, cell: Size, chrome: Size): { columns: number; rows: number } {
  return {
    columns: Math.max(0, Math.floor((rect.width - chrome.width) / cell.width)),
    rows: Math.max(0, Math.floor((rect.height - chrome.height) / cell.height)),
  };
}

export function drawsAgent(held: { columns: number; rows: number }): boolean {
  return held.columns >= leastDrawn.columns && held.rows >= leastDrawn.rows;
}
