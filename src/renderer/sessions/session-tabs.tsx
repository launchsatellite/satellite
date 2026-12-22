import { useEffect, useState, type DragEvent } from "react";
import type { AgentKey } from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { choiceOf } from "../agents/agent-choices.ts";
import { useAgentChoices } from "../agents/agents-context.tsx";
import { CommandButton } from "../commands/commands-context.tsx";
import { DiffTab, diffTabValue } from "../changes/diff-tab.tsx";
import { ViewTabs, viewTabValue, type CentreView } from "../extensions/view-tabs.tsx";
import { FileTabs, fileTabValue } from "../files/file-tabs.tsx";
import { Icon } from "../ui/icon.tsx";
import { StatusPixel } from "../ui/status-pixel.tsx";
import { Tab, Tabs } from "../ui/tabs.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { NewSessionMenu } from "./new-session-menu.tsx";
import { pixelLabel, pixelOf } from "./session-pixel.ts";
import { stopSentence, stopState } from "./stop-reasons.ts";
import type { SessionTab } from "./use-sessions.ts";

export interface CentreFiles {
  paths: readonly string[];
  active: number | null;
  front: boolean;
  onActivate: (index: number) => void;
  onClose: (index: number) => void;
  diff: { path: string; front: boolean; onActivate: () => void; onClose: () => void } | null;
  views: {
    open: readonly CentreView[];
    offered: readonly CentreView[];
    front: string | null;
    onOpen: (key: string) => void;
    onActivate: (key: string) => void;
    onClose: (key: string) => void;
  };
}

interface SessionTabsProps {
  agent: AgentKey;
  tabs: readonly SessionTab[];
  active: string | undefined;
  closing: ReadonlySet<string>;
  files: CentreFiles;
  onActivate: (key: string) => void;
  onStart: () => void;
  onClose: (key: string) => void;
  onMove: (key: string, before: string | null) => void;
}

const sessionDrag = "application/x-satellite-session";
const startValue = "start";
const hooksOffNote =
  "Claude Code's settings seem to keep its hooks off here, so this session never shows needs you.";

function dropBefore(
  event: DragEvent<HTMLElement>,
  tabs: readonly SessionTab[],
  index: number,
  dragged: string,
): string | null | undefined {
  const box = event.currentTarget.getBoundingClientRect();
  const after = event.clientX > box.left + box.width / 2;
  const before = (after ? tabs[index + 1] : tabs[index])?.key ?? null;
  const at = tabs.findIndex((tab) => tab.key === dragged);
  const stays = before === dragged || before === (tabs[at + 1]?.key ?? null);
  return at === -1 || stays ? undefined : before;
}

export function sessionTabId(key: string): string {
  return `session-tab-${key}`;
}

export function sessionPanelId(key: string): string {
  return `session-panel-${key}`;
}

export function SessionTabs({
  agent,
  tabs,
  active,
  closing,
  files,
  onActivate,
  onStart,
  onClose,
  onMove,
}: SessionTabsProps) {
  const agentName = choiceOf(useAgentChoices(), agent).name;
  const [dragged, setDragged] = useState<string>();
  const [dropAt, setDropAt] = useState<string | null>();
  const endDrag = () => {
    setDragged(undefined);
    setDropAt(undefined);
  };
  const frontPath = files.front && files.active !== null ? files.paths[files.active] : undefined;
  const noAgent = tabs.every((tab) => tab.program === "shell");
  const sessionValue = active ?? (noAgent ? startValue : null);
  const fileValue = frontPath === undefined ? sessionValue : fileTabValue(frontPath);
  const value =
    files.views.front !== null
      ? viewTabValue(files.views.front)
      : files.diff?.front === true
        ? diffTabValue
        : fileValue;
  const activeAt = tabs.findIndex((tab) => tab.key === active);
  useEffect(() => {
    const strip = document.querySelector("[data-testid='session-tabs']");
    if (strip === null) return;
    const resize = new ResizeObserver(() => {
      strip
        .querySelector("[role='tab'][aria-selected='true']")
        ?.parentElement?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
    resize.observe(strip);
    return () => {
      resize.disconnect();
    };
  }, [value, activeAt]);
  return (
    <div className="flex h-9 flex-none items-center gap-1 border-b border-line px-2 touch:min-h-12 phone:h-13 phone:gap-0">
      <Tabs
        label="Sessions, the terminal, open files and the diff"
        value={value}
        onChange={(next) => {
          const index = files.paths.findIndex((path) => fileTabValue(path) === next);
          const view = files.views.open.find((each) => viewTabValue(each.key) === next);
          if (view !== undefined) files.views.onActivate(view.key);
          else if (next === diffTabValue) files.diff?.onActivate();
          else if (index !== -1) files.onActivate(index);
          else if (next === startValue) onStart();
          else onActivate(next);
        }}
        testId="session-tabs"
        className="min-w-0 self-stretch overflow-x-auto [scrollbar-width:none]"
      >
        {noAgent && (
          <Tab value={startValue} id="session-tab-start" testId="session-tab-start">
            <span className="min-w-0 truncate">{agentName}</span>
          </Tab>
        )}
        {tabs.map((tab, index) => {
          const pixel = pixelOf(tab.status);
          const shell = tab.program === "shell";
          const testKey = shell ? "terminal" : String(tab.number);
          const name = visibleText(tab.name);
          const note = stopSentence(tab) ?? (tab.hooksOff ? hooksOffNote : undefined);
          const full = tab.title === null || shell ? name : `${name} · ${tab.agentName}`;
          const last = index === tabs.length - 1;
          return (
            <div
              key={tab.key}
              role="presentation"
              draggable
              onDragStart={(event) => {
                event.dataTransfer.setData(sessionDrag, tab.key);
                event.dataTransfer.effectAllowed = "move";
                setDragged(tab.key);
              }}
              onDragEnd={endDrag}
              onDragOver={(event) => {
                if (dragged === undefined || !event.dataTransfer.types.includes(sessionDrag))
                  return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setDropAt(dropBefore(event, tabs, index, dragged));
              }}
              onDragLeave={(event) => {
                const into = event.relatedTarget;
                if (into instanceof Node && event.currentTarget.contains(into)) return;
                setDropAt(undefined);
              }}
              onDrop={(event) => {
                if (dragged === undefined || !event.dataTransfer.types.includes(sessionDrag))
                  return;
                event.preventDefault();
                const before = dropBefore(event, tabs, index, dragged);
                endDrag();
                if (before !== undefined) onMove(dragged, before);
              }}
              className="relative flex-none"
            >
              {(dropAt === tab.key || (dropAt === null && last)) && (
                <span
                  aria-hidden
                  data-testid="session-drop-line"
                  className={`pointer-events-none absolute inset-y-0 z-10 w-0.5 bg-accent ${dropAt === null ? "right-0" : "left-0"}`}
                />
              )}
              <Tab
                value={tab.key}
                id={sessionTabId(tab.key)}
                panel={sessionPanelId(tab.key)}
                testId={`session-tab-${testKey}`}
                tooltip={note === undefined ? full : `${full} · ${note}`}
                description={tab.hooksOff ? hooksOffNote : undefined}
                close={{
                  label: `Close ${name}`,
                  testId: `close-session-${testKey}`,
                  onClose: () => {
                    onClose(tab.key);
                  },
                }}
                className={
                  closing.has(tab.terminalId)
                    ? "opacity-60 transition-opacity delay-200"
                    : undefined
                }
                data-state={tab.status}
                data-hooks-off={tab.hooksOff ? "" : undefined}
              >
                {shell ? (
                  <Icon name="terminal" />
                ) : (
                  <StatusPixel state={pixel} size={6} label={stopState(tab) ?? pixelLabel(pixel)} />
                )}
                <span dir="ltr" className="min-w-0 truncate [unicode-bidi:isolate]">
                  <VisibleName text={tab.name} />
                </span>
              </Tab>
            </div>
          );
        })}
        <FileTabs paths={files.paths} active={files.active} onClose={files.onClose} />
        {files.diff !== null && <DiffTab path={files.diff.path} onClose={files.diff.onClose} />}
        <ViewTabs views={files.views.open} onClose={files.views.onClose} />
      </Tabs>
      <CommandButton
        command="session.new"
        variant="ghost"
        size="small"
        icon="plus"
        label={`New ${agentName} session`}
        tooltip={`New ${agentName} session`}
        testId="new-session"
        className="flex-none"
      />
      <NewSessionMenu agent={agent} views={files.views.offered} onView={files.views.onOpen} />
    </div>
  );
}
