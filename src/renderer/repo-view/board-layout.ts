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

export type Side = "left" | "right" | "top" | "bottom";

export type Drop =
  { kind: "swap"; key: string } | { kind: "beside"; key: string; side: Side } | { kind: "strip" };

export interface Point {
  x: number;
  y: number;
}

export type Box = Omit<TileRect, "key">;

function inBox(box: Box, point: Point): boolean {
  return (
    point.x >= box.x &&
    point.x < box.x + box.width &&
    point.y >= box.y &&
    point.y < box.y + box.height
  );
}

export const emptyStripHeight = 56;

export function stripBox(area: Size, shown: boolean): Box | undefined {
  if (shown) return { x: area.width + tileGap, y: 0, width: stripWidth, height: area.height };
  if (area.width < stripWidth * 2 || area.height < emptyStripHeight * 2) return undefined;
  return {
    x: area.width - stripWidth,
    y: area.height - emptyStripHeight,
    width: stripWidth,
    height: emptyStripHeight,
  };
}

export function placedBeside(board: Board, key: string, target: string, side: Side): Board {
  if (key === target) return board;
  const rest = takenOff(board, key);
  const to = located(rest, target);
  const column = to === undefined ? undefined : rest[to.column];
  if (to === undefined || column === undefined) return board;
  if (side === "left" || side === "right") {
    const half = column.share / 2;
    const at = side === "left" ? to.column : to.column + 1;
    const halved = withColumn(rest, to.column, { ...column, share: half });
    return [
      ...halved.slice(0, at),
      { share: half, tiles: [{ key, share: 1 }] },
      ...halved.slice(at),
    ];
  }
  const half = (column.tiles[to.index]?.share ?? 1) / 2;
  const tiles = column.tiles.map((tile, at) => (at === to.index ? { ...tile, share: half } : tile));
  const at = side === "top" ? to.index : to.index + 1;
  return withColumn(rest, to.column, {
    ...column,
    tiles: [...tiles.slice(0, at), { key, share: half }, ...tiles.slice(at)],
  });
}

function sideOf(rect: TileRect, point: Point): Side | undefined {
  const near: [Side, number][] = [
    ["left", (point.x - rect.x) / rect.width],
    ["right", (rect.x + rect.width - point.x) / rect.width],
    ["top", (point.y - rect.y) / rect.height],
    ["bottom", (rect.y + rect.height - point.y) / rect.height],
  ];
  const [closest] = near.filter(([, at]) => at < 0.25).sort((a, b) => a[1] - b[1]);
  return closest?.[0];
}

export function dropped(board: Board, key: string, drop: Drop): Board {
  if (drop.kind === "strip") return takenOff(board, key);
  if (drop.kind === "swap") return swappedIn(board, key, drop.key);
  return placedBeside(board, key, drop.key, drop.side);
}

function keepsLeast(board: Board, area: Size): boolean {
  const slack = 0.5;
  return tileRects(board, area).every(
    (rect) => rect.width >= leastTile.width - slack && rect.height >= leastTile.height - slack,
  );
}

export function dropAt(
  board: Board,
  area: Size,
  point: Point,
  dragged: string,
  strip: Box | undefined,
): Drop | undefined {
  const rects = tileRects(board, area);
  if (strip !== undefined && inBox(strip, point)) {
    return rects.some((rect) => rect.key === dragged) ? { kind: "strip" } : undefined;
  }
  const rect = rects.find((one) => inBox(one, point));
  if (rect === undefined || rect.key === dragged) return undefined;
  const side = sideOf(rect, point);
  const beside =
    side === undefined ? undefined : ({ kind: "beside", key: rect.key, side } as const);
  if (beside !== undefined && keepsLeast(dropped(board, dragged, beside), area)) return beside;
  return { kind: "swap", key: rect.key };
}

export function dropArea(
  board: Board,
  key: string,
  drop: Drop,
  area: Size,
): Omit<TileRect, "key"> | undefined {
  if (drop.kind === "strip") return undefined;
  return tileRects(dropped(board, key, drop), area).find((rect) => rect.key === key);
}
