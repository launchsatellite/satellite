import { useLayoutEffect, useState, type PointerEvent, type ReactNode } from "react";
import type { ProjectView, WorkspaceRef } from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import type { CommandId } from "../commands/command-registry.ts";
import { CommandButton, commandShortcut, useCommands } from "../commands/commands-context.tsx";
import { AboutButton } from "../projects/about-button.tsx";
import { workspaceLabel } from "../projects/use-projects.ts";
import { workspaceGroups } from "../projects/workspace-groups.ts";
import { statusWords } from "../sessions/agent-list.ts";
import { pixelOf, type ShownStatus } from "../sessions/session-pixel.ts";
import type { SessionTab, Sessions } from "../sessions/use-sessions.ts";
import { Button } from "../ui/button.tsx";
import { codeType } from "../ui/code-type.ts";
import { KeyHint } from "../ui/key-hint.tsx";
import { Segmented } from "../ui/segmented.tsx";
import { ProjectTile } from "../ui/project-tile.tsx";
import { StatusPixel } from "../ui/status-pixel.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { TopRow, type Frame } from "../window/top-row.tsx";
import { boardKeys, type Board } from "./board-layout.ts";
import { stripOrder, type Size } from "./tile-layout.ts";
import type { BoardControl } from "./use-board.ts";

export interface RepoTile {
  ref: WorkspaceRef;
  tab: SessionTab;
  repo: string;
  label: string;
  testKey: string;
}

export interface RepoTiles {
  name: string;
  tiles: readonly RepoTile[];
  filled: boolean;
  onFocus: (tile: RepoTile) => void;
  onChoose: (tile: RepoTile) => void;
  onTakeOff?: (tile: RepoTile) => void;
  board?: BoardControl;
}

const tileCommands: readonly CommandId[] = [
  "tile.focus-1",
  "tile.focus-2",
  "tile.focus-3",
  "tile.focus-4",
  "tile.focus-5",
  "tile.focus-6",
  "tile.focus-7",
  "tile.focus-8",
  "tile.focus-9",
];
const settleMs = 50;

export const tileChrome: Size = { width: 2 + 16 + 14, height: 2 + 30 + 16 };

export function tileCommand(index: number): CommandId | undefined {
  return tileCommands[index];
}

export function sameRef(a: WorkspaceRef | null, b: WorkspaceRef): boolean {
  return a?.projectId === b.projectId && a.workspace === b.workspace;
}

export function repoTiles(project: ProjectView | undefined, sessions: Sessions): RepoTile[] {
  if (project === undefined) return [];
  const listed = workspaceGroups(project.workspaces).flatMap(({ workspace, nested }) => [
    workspace,
    ...nested,
  ]);
  return listed.flatMap((workspace) => {
    const ref = { projectId: project.id, workspace: workspace.key };
    const label = workspaceLabel(project, workspace);
    return sessions.agentsOf(ref).map((tab) => ({
      ref,
      tab,
      repo: project.name,
      label,
      testKey: `${workspace.name ?? "main"}-${String(tab.number)}`,
    }));
  });
}

export function placeOrder(tiles: readonly RepoTile[], board: Board | undefined): RepoTile[] {
  if (board === undefined) return [...tiles];
  const placed = boardKeys(board);
  return [
    ...placed.flatMap((key) => tiles.filter((tile) => tile.tab.key === key)),
    ...stripOrder(
      tiles.filter((tile) => !placed.includes(tile.tab.key)),
      undefined,
      (tile) => tile.tab.needsSince,
    ),
  ];
}

export function focusedTile(
  tiles: readonly RepoTile[],
  sessions: Sessions,
  selected: WorkspaceRef | null,
): RepoTile | undefined {
  const active = tiles.filter((tile) => tile.tab.key === sessions.activeAgentOf(tile.ref));
  return active.find((tile) => sameRef(selected, tile.ref)) ?? active[0] ?? tiles[0];
}

export function tileName(tile: RepoTile, withRepo = false): string {
  const place = withRepo ? `${visibleText(tile.repo)}, ` : "";
  return `${place}${visibleText(tile.label)}, ${visibleText(tile.tab.name)}`;
}

export function measuredCell(): Size {
  const ratio = window.devicePixelRatio;
  const context = document.createElement("canvas").getContext("2d");
  const fallback = codeType.fontSize * 1.2 * codeType.terminalLineHeight;
  if (context === null) return { width: codeType.fontSize * 0.6, height: fallback };
  context.font = `${String(codeType.fontSize)}px ${codeType.fontFamily}`;
  const sample = context.measureText("W".repeat(32));
  const height =
    (sample.fontBoundingBoxAscent + sample.fontBoundingBoxDescent) * codeType.terminalLineHeight;
  return {
    width: Math.ceil((sample.width / 32) * ratio) / ratio,
    height: Math.ceil(height * ratio) / ratio,
  };
}

export function useSettledSize(element: HTMLElement | null): Size | undefined {
  const [size, setSize] = useState<Size>();
  useLayoutEffect(() => {
    if (element === null) return;
    const read = () => {
      setSize({ width: element.clientWidth, height: element.clientHeight });
    };
    read();
    let timer = 0;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(read, settleMs);
    });
    observer.observe(element);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [element]);
  return size;
}

function StateWord({ status }: { status: ShownStatus }) {
  return (
    <span
      className={`flex-none text-[11.5px] ${status === "needs-you" ? "font-semibold text-sigfg" : "text-dim"}`}
    >
      {statusWords[status]}
    </span>
  );
}

function TileKey({ index }: { index: number }) {
  const registry = useCommands();
  const command = tileCommand(index);
  const found = command === undefined ? undefined : registry.get(command);
  const keys = found === undefined ? undefined : commandShortcut(found);
  return keys === undefined ? null : <KeyHint keys={keys} />;
}

export function TileHeader({
  tile,
  index,
  repo,
  size,
  onTakeOff,
  onDragStart,
}: {
  tile: RepoTile;
  index: number;
  repo?: string;
  size?: string;
  onTakeOff?: () => void;
  onDragStart?: (event: PointerEvent<HTMLElement>) => void;
}) {
  const pixel = pixelOf(tile.tab.status);
  return (
    <div
      onPointerDown={onDragStart}
      className="group/header @container flex touch-none select-none h-[30px] flex-none items-center gap-[7px] border-b border-line pr-1 pl-[10px] text-[12px] whitespace-nowrap"
    >
      <StatusPixel state={pixel} size={6} />
      {repo !== undefined && <ProjectTile projectId={tile.ref.projectId} size={14} />}
      {repo !== undefined && (
        <span
          dir="ltr"
          className="min-w-0 shrink-[2] truncate text-dim [unicode-bidi:isolate] @max-[300px]:hidden"
        >
          <VisibleName text={repo} />
          <span aria-hidden="true"> /</span>
        </span>
      )}
      <span dir="ltr" className="min-w-0 truncate font-semibold [unicode-bidi:isolate]">
        <VisibleName text={tile.label} />
      </span>
      <span className="min-w-0 shrink-[3] truncate text-[11px] text-dim @max-[360px]:hidden">
        <VisibleName text={tile.tab.name} />
      </span>
      <span className="flex-1" />
      {size !== undefined && (
        <span className="flex-none font-pixel text-[11px] text-fg2 uppercase">{size}</span>
      )}
      <StateWord status={tile.tab.status} />
      <TileKey index={index} />
      {onTakeOff !== undefined && (
        <Button
          variant="ghost"
          size="small"
          icon="minus"
          label="Move to the strip"
          tooltip="Move to the strip"
          onClick={onTakeOff}
          testId={`take-off-${tile.testKey}`}
          className="size-5 flex-none px-0 opacity-0 group-hover/header:opacity-100 focus-visible:opacity-100 group-aria-[current=true]/tile:opacity-100"
        />
      )}
    </div>
  );
}

export function StripCell({
  tile,
  index,
  repo,
  onFocus,
  onDragStart,
}: {
  tile: RepoTile;
  index: number;
  repo?: string;
  onFocus: (tile: RepoTile) => void;
  onDragStart?: (event: PointerEvent<HTMLElement>) => void;
}) {
  return (
    <button
      type="button"
      data-testid={`strip-${tile.testKey}`}
      onPointerDown={onDragStart}
      data-state={tile.tab.status}
      onClick={() => {
        onFocus(tile);
      }}
      className={`flex flex-none flex-col rounded-[8px] border bg-bg text-left select-none hover:border-ctl focus-visible:outline-2 focus-visible:outline-accent ${tile.tab.status === "needs-you" ? "border-signal" : "border-line"}`}
    >
      <span className="flex h-[30px] w-full items-center gap-[7px] border-b border-line pr-2 pl-[10px] text-[12px] whitespace-nowrap">
        <StatusPixel state={pixelOf(tile.tab.status)} size={6} />
        <span dir="ltr" className="min-w-0 truncate font-semibold [unicode-bidi:isolate]">
          <VisibleName text={tile.label} />
        </span>
        <span className="flex-1" />
        <StateWord status={tile.tab.status} />
      </span>
      <span className="flex w-full items-center gap-2 px-[10px] py-2 text-[11px] text-fg2">
        <span className="min-w-0 flex-1 truncate">
          <VisibleName text={repo === undefined ? tile.tab.name : `${repo} · ${tile.tab.name}`} />
        </span>
        <TileKey index={index} />
      </span>
    </button>
  );
}

export function TileStrip({
  tiles,
  order,
  onFocus,
}: {
  tiles: readonly RepoTile[];
  order: readonly RepoTile[];
  onFocus: (tile: RepoTile) => void;
}) {
  return (
    <div
      data-testid="tile-strip"
      aria-label="Other sessions"
      role="group"
      style={{ gridColumn: 2, gridRow: 1 }}
      className="flex min-h-0 flex-col gap-[6px] overflow-y-auto"
    >
      {order.map((tile) => (
        <StripCell key={tile.tab.key} tile={tile} index={tiles.indexOf(tile)} onFocus={onFocus} />
      ))}
    </div>
  );
}

export function RepoHeader({
  name,
  count,
  railHidden,
  frame,
  edges,
  lead,
}: {
  name: string;
  count: number;
  railHidden: boolean;
  frame: Frame;
  edges: { left: number; right: number };
  lead: ReactNode;
}) {
  return (
    <TopRow
      as="header"
      frame={frame}
      left={edges.left}
      right={edges.right}
      pad={[16, 10]}
      testId="workspace-header"
      focusable
      className="h-12 min-w-0 gap-[10px] border-b border-line whitespace-nowrap focus:outline-none"
    >
      {lead}
      <h1
        data-testid="workspace-title"
        dir="ltr"
        className="min-w-0 shrink truncate text-[14px] font-semibold [unicode-bidi:isolate]"
      >
        <VisibleName text={name} />
        <span className="font-normal text-dim">
          {" · "}
          {count === 1 ? "1 session" : `${String(count)} sessions`}
        </span>
      </h1>
      <span className="flex-1" />
      <AboutButton />
      {railHidden && (
        <CommandButton
          command="rail.toggle"
          variant="ghost"
          size="small"
          icon="rail"
          label="Show the rail"
          tooltip="Show the rail"
          testId="rail-show"
        />
      )}
    </TopRow>
  );
}

export type AgentsView = "list" | "board";

export function AgentsViewChoice({
  value,
  onChange,
}: {
  value: AgentsView;
  onChange: (view: AgentsView) => void;
}) {
  return (
    <Segmented<AgentsView>
      label="View"
      value={value}
      onChange={onChange}
      options={[
        { value: "list", label: "List", testId: "agents-view-list" },
        { value: "board", label: "Board", testId: "agents-view-board" },
      ]}
    />
  );
}

export function BoardHeader({
  count,
  repos,
  railHidden,
  frame,
  edges,
  lead,
  onBack,
  onView,
}: {
  count: number;
  repos: number;
  railHidden: boolean;
  frame: Frame;
  edges: { left: number; right: number };
  lead: ReactNode;
  onBack: () => void;
  onView: (view: AgentsView) => void;
}) {
  return (
    <TopRow
      as="header"
      frame={frame}
      left={edges.left}
      right={edges.right}
      pad={[16, 10]}
      testId="workspace-header"
      focusable
      className="h-12 min-w-0 gap-[10px] border-b border-line whitespace-nowrap focus:outline-none"
    >
      {lead}
      <Button
        variant="ghost"
        size="small"
        icon="arrow-left"
        label="Back"
        tooltip="Back"
        onClick={onBack}
        testId="board-back"
        className="flex-none"
      />
      <h1
        data-testid="workspace-title"
        className="min-w-0 shrink truncate text-[14px] font-semibold"
      >
        Agents
        <span className="font-normal text-dim">
          {" · "}
          {count === 1 ? "1 session" : `${String(count)} sessions`} in{" "}
          {repos === 1 ? "1 project" : `${String(repos)} projects`}
        </span>
      </h1>
      <span className="flex-1" />
      <CommandButton
        command="board.even-out"
        variant="ghost"
        size="small"
        label="Even out"
        tooltip="Give every tile the same room"
        testId="board-even-out"
      >
        Even out
      </CommandButton>
      <AgentsViewChoice value="board" onChange={onView} />
      {railHidden && (
        <CommandButton
          command="rail.toggle"
          variant="ghost"
          size="small"
          icon="rail"
          label="Show the rail"
          tooltip="Show the rail"
          testId="rail-show"
        />
      )}
    </TopRow>
  );
}

export function NoTiles({ name, board = false }: { name: string; board?: boolean }) {
  return (
    <div className="flex flex-1 items-center justify-center p-8 text-center">
      <p data-testid="repo-view-empty" className="max-w-[360px] text-[13px] text-fg2">
        {board
          ? "No agent session is open in any project."
          : `No workspace in ${visibleText(name)} has an agent session yet. Pick one on the left to start one.`}
      </p>
    </div>
  );
}
