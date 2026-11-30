import { useLayoutEffect, useState, type ReactNode } from "react";
import type { ProjectView, SessionStatus, WorkspaceRef } from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import type { CommandId } from "../commands/command-registry.ts";
import { CommandButton, commandShortcut, useCommands } from "../commands/commands-context.tsx";
import { AboutButton } from "../projects/about-button.tsx";
import { workspaceLabel } from "../projects/use-projects.ts";
import { workspaceGroups } from "../projects/workspace-groups.ts";
import { statusWords } from "../sessions/agent-list.ts";
import { pixelOf } from "../sessions/session-pixel.ts";
import type { SessionTab, Sessions } from "../sessions/use-sessions.ts";
import { codeType } from "../ui/code-type.ts";
import { KeyHint } from "../ui/key-hint.tsx";
import { StatusPixel } from "../ui/status-pixel.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { TopRow, type Frame } from "../window/top-row.tsx";
import type { Size } from "./tile-layout.ts";

export interface RepoTile {
  ref: WorkspaceRef;
  tab: SessionTab;
  label: string;
  testKey: string;
}

export interface RepoTiles {
  name: string;
  tiles: readonly RepoTile[];
  filled: boolean;
  onFocus: (tile: RepoTile) => void;
  onChoose: (tile: RepoTile) => void;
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
      label,
      testKey: `${workspace.name ?? "main"}-${String(tab.number)}`,
    }));
  });
}

export function focusedTile(
  tiles: readonly RepoTile[],
  sessions: Sessions,
  selected: WorkspaceRef | null,
): RepoTile | undefined {
  const active = tiles.filter((tile) => tile.tab.key === sessions.activeAgentOf(tile.ref));
  return active.find((tile) => sameRef(selected, tile.ref)) ?? active[0];
}

export function tileName(tile: RepoTile): string {
  return `${visibleText(tile.label)}, ${visibleText(tile.tab.name)}`;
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

function StateWord({ status }: { status: SessionStatus }) {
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

export function TileHeader({ tile, index }: { tile: RepoTile; index: number }) {
  const pixel = pixelOf(tile.tab.status);
  return (
    <div className="flex h-[30px] flex-none items-center gap-[7px] border-b border-line pr-2 pl-[10px] text-[12px] whitespace-nowrap">
      <StatusPixel state={pixel} size={6} />
      <span dir="ltr" className="min-w-0 truncate font-semibold [unicode-bidi:isolate]">
        <VisibleName text={tile.label} />
      </span>
      <span className="min-w-0 truncate text-[11px] text-dim">
        <VisibleName text={tile.tab.name} />
      </span>
      <span className="flex-1" />
      <StateWord status={tile.tab.status} />
      <TileKey index={index} />
    </div>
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
        <button
          key={tile.tab.key}
          type="button"
          data-testid={`strip-${tile.testKey}`}
          data-state={tile.tab.status}
          onClick={() => {
            onFocus(tile);
          }}
          className={`flex flex-none flex-col rounded-[8px] border bg-bg text-left hover:border-ctl focus-visible:outline-2 focus-visible:outline-accent ${tile.tab.status === "needs-you" ? "border-signal" : "border-line"}`}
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
              <VisibleName text={tile.tab.name} />
            </span>
            <TileKey index={tiles.indexOf(tile)} />
          </span>
        </button>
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

export function NoTiles({ name }: { name: string }) {
  return (
    <div className="flex flex-1 items-center justify-center p-8 text-center">
      <p data-testid="repo-view-empty" className="max-w-[360px] text-[13px] text-fg2">
        No workspace in {visibleText(name)} has a Claude Code session yet. Pick one on the left to
        start one.
      </p>
    </div>
  );
}
