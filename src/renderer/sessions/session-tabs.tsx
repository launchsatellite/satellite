import { useEffect } from "react";
import { CommandButton } from "../commands/commands-context.tsx";
import { DiffTab, diffTabValue } from "../changes/diff-tab.tsx";
import { FileTabs, fileTabValue } from "../files/file-tabs.tsx";
import { StatusPixel } from "../ui/status-pixel.tsx";
import { Tab, Tabs } from "../ui/tabs.tsx";
import { hooksOffNote } from "./send-to-claude-code.ts";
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
}

interface SessionTabsProps {
  tabs: readonly SessionTab[];
  active: string | undefined;
  closing: ReadonlySet<string>;
  files: CentreFiles;
  onActivate: (key: string) => void;
  onClose: (key: string) => void;
}

const startValue = "start";

export function sessionTabId(key: string): string {
  return `session-tab-${key}`;
}

export function sessionPanelId(key: string): string {
  return `session-panel-${key}`;
}

export function SessionTabs({
  tabs,
  active,
  closing,
  files,
  onActivate,
  onClose,
}: SessionTabsProps) {
  const frontPath = files.front && files.active !== null ? files.paths[files.active] : undefined;
  const sessionValue = active ?? (tabs.length === 0 ? startValue : null);
  const fileValue = frontPath === undefined ? sessionValue : fileTabValue(frontPath);
  const value = files.diff?.front === true ? diffTabValue : fileValue;
  useEffect(() => {
    document
      .querySelector("[data-testid='session-tabs'] [role='tab'][aria-selected='true']")
      ?.parentElement?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [value]);
  return (
    <div className="flex h-9 flex-none items-center gap-1 border-b border-line px-2">
      <Tabs
        label="Claude Code sessions, open files and the diff"
        value={value}
        onChange={(next) => {
          const index = files.paths.findIndex((path) => fileTabValue(path) === next);
          if (next === diffTabValue) files.diff?.onActivate();
          else if (index !== -1) files.onActivate(index);
          else onActivate(next);
        }}
        testId="session-tabs"
        className="min-w-0 self-stretch overflow-x-auto [scrollbar-width:none]"
      >
        {tabs.length === 0 && (
          <Tab value={startValue} id="session-tab-start" testId="session-tab-start">
            Claude Code
          </Tab>
        )}
        {tabs.map((tab) => {
          const pixel = pixelOf(tab.status);
          const name = `Session ${String(tab.number)}`;
          const note = stopSentence(tab) ?? (tab.hooksOff ? hooksOffNote : undefined);
          return (
            <Tab
              key={tab.key}
              value={tab.key}
              id={sessionTabId(tab.key)}
              panel={sessionPanelId(tab.key)}
              testId={`session-tab-${String(tab.number)}`}
              tooltip={note}
              description={tab.hooksOff ? hooksOffNote : undefined}
              close={{
                label: `Close ${name}`,
                testId: `close-session-${String(tab.number)}`,
                onClose: () => {
                  onClose(tab.key);
                },
              }}
              className={
                closing.has(tab.terminalId) ? "opacity-60 transition-opacity delay-200" : undefined
              }
              data-state={tab.status}
              data-hooks-off={tab.hooksOff ? "" : undefined}
            >
              <StatusPixel state={pixel} size={6} label={stopState(tab) ?? pixelLabel(pixel)} />
              {name}
            </Tab>
          );
        })}
        <FileTabs paths={files.paths} active={files.active} onClose={files.onClose} />
        {files.diff !== null && <DiffTab path={files.diff.path} onClose={files.diff.onClose} />}
      </Tabs>
      <CommandButton
        command="session.new"
        variant="ghost"
        size="small"
        icon="plus"
        label="New session"
        testId="new-session"
      />
    </div>
  );
}
