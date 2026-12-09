import { isDeck } from "../../shared/deck.ts";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { agentStateWords } from "../sessions/agent-list.ts";
import { pixelOf } from "../sessions/session-pixel.ts";
import { Button } from "../ui/button.tsx";
import { DropTarget } from "../ui/file-drop.tsx";
import { StatusPixel } from "../ui/status-pixel.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import {
  pairSizes,
  resized,
  leastTile,
  sharedEvenly,
  stripWidth,
  dropArea,
  type Board,
  type Divider,
  type DividerRect,
  type Box,
  type Drop,
} from "./board-layout.ts";
import { StripCell, type RepoTile } from "./board-tiles.tsx";
export { stripWidth } from "./board-layout.ts";
import type { Size } from "./tile-layout.ts";

interface Drag {
  pointerId: number;
  start: number;
  board: Board;
  sizes: readonly [number, number];
}

const keyStep = 16;

function dividerName(divider: Divider): string {
  return divider.kind === "column"
    ? `Resize columns ${String(divider.index + 1)} and ${String(divider.index + 2)}`
    : `Resize tiles ${String(divider.index + 1)} and ${String(divider.index + 2)} of column ${String(divider.column + 1)}`;
}

function BoardDivider({
  rect,
  board,
  area,
  offset,
  onChange,
  onDragging,
}: {
  rect: DividerRect;
  board: Board;
  area: Size;
  offset: number;
  onChange: (next: Board) => void;
  onDragging: (dragging: boolean) => void;
}) {
  const drag = useRef<Drag | null>(null);
  const [active, setActive] = useState(false);
  const across = rect.divider.kind === "column";
  const stopped = useRef(onDragging);
  useEffect(() => {
    stopped.current = onDragging;
  }, [onDragging]);
  useEffect(
    () => () => {
      if (drag.current !== null) stopped.current(false);
    },
    [],
  );
  const at = (event: PointerEvent) => (across ? event.clientX : event.clientY);
  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      start: at(event),
      board,
      sizes: pairSizes(board, rect.divider, area),
    };
    setActive(true);
    onDragging(true);
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    onChange(resized(current.board, rect.divider, current.sizes, at(event) - current.start));
  };
  const end = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    setActive(false);
    onDragging(false);
  };
  const press = (event: KeyboardEvent<HTMLDivElement>) => {
    const back = across ? "ArrowLeft" : "ArrowUp";
    const forth = across ? "ArrowRight" : "ArrowDown";
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      onChange(sharedEvenly(board, rect.divider));
      return;
    }
    if (event.key !== back && event.key !== forth) return;
    event.preventDefault();
    const sizes = pairSizes(board, rect.divider, area);
    onChange(resized(board, rect.divider, sizes, event.key === forth ? keyStep : -keyStep));
  };
  const [before, after] = pairSizes(board, rect.divider, area);
  const least = across ? leastTile.width : leastTile.height;
  return (
    <div
      role="separator"
      aria-orientation={across ? "vertical" : "horizontal"}
      aria-label={dividerName(rect.divider)}
      aria-valuenow={Math.round(before)}
      aria-valuemin={least}
      aria-valuemax={Math.max(least, Math.round(before + after - least))}
      tabIndex={0}
      data-testid={`board-divider-${rect.divider.kind}-${rect.divider.kind === "row" ? `${String(rect.divider.column)}-` : ""}${String(rect.divider.index)}`}
      style={{
        left: offset + rect.x,
        top: offset + rect.y,
        width: rect.width,
        height: rect.height,
      }}
      className={`group absolute z-10 touch-none outline-none select-none ${across ? "cursor-col-resize" : "cursor-row-resize"}`}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onDoubleClick={() => {
        onChange(sharedEvenly(board, rect.divider));
      }}
      onKeyDown={press}
    >
      <span
        className={`absolute ${across ? "inset-y-0 left-[2px] w-0.5" : "inset-x-0 top-[2px] h-0.5"} transition-colors duration-[120ms] motion-reduce:transition-none ${active ? "bg-accent" : "group-hover:bg-ctl group-focus-visible:bg-accent"}`}
      />
    </div>
  );
}

export function BoardDividers({
  rects,
  board,
  area,
  offset,
  onChange,
  onDragging,
}: {
  rects: readonly DividerRect[];
  board: Board;
  area: Size;
  offset: number;
  onChange: (next: Board) => void;
  onDragging: (dragging: boolean) => void;
}) {
  return (
    <>
      {rects.map((rect) => (
        <BoardDivider
          key={`${rect.divider.kind}-${rect.divider.kind === "row" ? String(rect.divider.column) : ""}-${String(rect.divider.index)}`}
          rect={rect}
          board={board}
          area={area}
          offset={offset}
          onChange={onChange}
          onDragging={onDragging}
        />
      ))}
    </>
  );
}

export function BoardStrip({
  order,
  first,
  named,
  onFocus,
  onPutAllOn,
  onDragStart,
}: {
  order: readonly RepoTile[];
  first: number;
  named: boolean;
  onFocus: (tile: RepoTile) => void;
  onPutAllOn: () => void;
  onDragStart: (key: string) => (event: PointerEvent<HTMLElement>) => void;
}) {
  return (
    <div
      data-testid="tile-strip"
      aria-label="Not on the board"
      role="group"
      style={{ width: stripWidth }}
      className="absolute top-[6px] right-[6px] bottom-[6px] flex flex-col gap-[6px] overflow-y-auto"
    >
      <div className="flex h-6 flex-none items-center gap-[6px] pl-1 text-[11.5px] font-semibold text-dim">
        Not on the board
        <span className="font-pixel text-[11px] uppercase">{order.length}</span>
        <span className="flex-1" />
        <Button
          variant="ghost"
          size="small"
          icon="plus"
          label="Put every session on the board"
          tooltip="Put every session on the board"
          onClick={onPutAllOn}
          testId="board-put-all-on"
        />
      </div>
      {order.map((tile, index) => (
        <StripCell
          key={tile.tab.key}
          tile={tile}
          index={first + index}
          repo={named ? tile.repo : undefined}
          onFocus={onFocus}
          onDragStart={onDragStart(tile.tab.key)}
        />
      ))}
    </div>
  );
}

export function CompactState({
  tile,
  repo,
  focused,
}: {
  tile: RepoTile;
  repo: string;
  focused: boolean;
}) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = card.current;
    if (!focused || element === null) return;
    const held = document.activeElement;
    const stray =
      held === null || held === document.body || element.parentElement?.contains(held) === true;
    if (stray) element.focus({ preventScroll: true });
  }, [focused]);
  return (
    <div
      ref={card}
      tabIndex={-1}
      data-testid={`compact-${tile.testKey}`}
      className="flex min-h-0 flex-1 flex-col items-start justify-center gap-[6px] overflow-hidden p-3 focus:outline-none"
    >
      <span
        className={`flex items-center gap-2 text-[12.5px] ${tile.tab.status === "needs-you" ? "font-semibold text-sigfg" : "text-fg2"}`}
      >
        <StatusPixel state={pixelOf(tile.tab.status)} />
        {agentStateWords(tile.tab)}
      </span>
      <span className="max-w-full truncate text-[12px] text-dim">
        <VisibleName
          text={
            isDeck(tile.ref.projectId)
              ? `${tile.label} · ${tile.tab.name}`
              : `${repo} · ${tile.label} · ${tile.tab.name}`
          }
        />
      </span>
      <span className="text-[11.5px] text-dim">Grow the tile to see the terminal.</span>
    </div>
  );
}

function dropWords(drop: Drop, name: string): string {
  if (drop.kind === "strip") return "Drop to move it to the strip";
  if (drop.kind === "swap") return `Drop to swap with ${name}`;
  if (drop.side === "top") return `Drop to put it above ${name}`;
  if (drop.side === "bottom") return `Drop to put it below ${name}`;
  return `Drop to put it beside ${name}`;
}

export function BoardDrop({
  drop,
  strip,
  board,
  dragged,
  area,
  offset,
  nameOf,
}: {
  drop: Drop;
  strip: Box | undefined;
  board: Board;
  dragged: string;
  area: Size;
  offset: number;
  nameOf: (key: string) => string;
}) {
  const box = drop.kind === "strip" ? strip : dropArea(board, dragged, drop, area);
  if (box === undefined) return null;
  const place = { left: offset + box.x, top: offset + box.y, width: box.width, height: box.height };
  return (
    <div style={place} className="pointer-events-none absolute z-30">
      <DropTarget
        label={dropWords(drop, drop.kind === "strip" ? "" : nameOf(drop.key))}
        testId="board-drop"
      />
    </div>
  );
}

export function EmptyStrip({ box, offset }: { box: Box; offset: number }) {
  return (
    <div
      data-testid="board-empty-strip"
      aria-hidden="true"
      style={{ left: offset + box.x, top: offset + box.y, width: box.width, height: box.height }}
      className="pointer-events-none absolute z-20 grid place-items-center rounded-[8px] border border-dashed border-ctl bg-raised px-3 text-center text-[12px] text-dim"
    >
      Drop here to move it to the strip
    </div>
  );
}
