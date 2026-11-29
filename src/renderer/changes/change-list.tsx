import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { ChangedFile } from "../../shared/bridge-contract.ts";
import { rowLook, rowReach, rowRing } from "../ui/row-look.ts";
import { useListTooltip } from "../ui/tooltip.tsx";
import { ChangedCounts, ChangedPath } from "./changed-path.tsx";
import {
  leftOutSentence,
  letterColours,
  longPathsSentence,
  moreSentence,
  rowName,
  unopenedWords,
} from "./change-words.ts";

interface ChangeListProps {
  files: readonly ChangedFile[];
  more: number;
  longPaths: number;
  untrackedLeftOut: boolean;
  selected: string | undefined;
  unopened: (file: ChangedFile) => boolean;
  onOpen: (path: string) => void;
}

function targetRow(key: string, at: number, last: number): number | undefined {
  const targets: Record<string, number | undefined> = {
    ArrowDown: Math.min(at + 1, last),
    ArrowUp: Math.max(at - 1, 0),
    Home: 0,
    End: last,
  };
  return targets[key];
}

export function ChangeList({
  files,
  more,
  longPaths,
  untrackedLeftOut,
  selected,
  unopened,
  onOpen,
}: ChangeListProps) {
  const tips = useListTooltip();
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.querySelector("[aria-selected='true']")?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const [focused, setFocused] = useState({ selected, path: selected });
  if (focused.selected !== selected) setFocused({ selected, path: selected });
  const stop = [focused.path, selected].find((path) => files.some((file) => file.path === path));
  const stopPath = stop ?? files[0]?.path;
  const move = (event: KeyboardEvent<HTMLUListElement>) => {
    const rows = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
    const at = rows.findIndex((row) => row === document.activeElement);
    const target = at === -1 ? undefined : targetRow(event.key, at, rows.length - 1);
    if (target === undefined) return;
    event.preventDefault();
    rows[target]?.focus();
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto py-1 [scrollbar-gutter:stable]">
      <ul
        ref={list}
        data-testid="changes-list"
        role="listbox"
        aria-label="Changed files"
        aria-keyshortcuts="j k n p"
        onKeyDown={move}
        {...tips.events}
      >
        {files.map((file, index) => {
          const current = file.path === selected;
          const testId = `changes-file-${String(index)}`;
          const dot = unopened(file);
          const label = `${rowName(file)}${dot ? unopenedWords : ""}`;
          return (
            <li key={file.path} role="none" className="px-1">
              <button
                type="button"
                data-testid={testId}
                data-tip={label}
                data-path={file.path}
                data-state={file.letter}
                data-unopened={dot ? "true" : "false"}
                role="option"
                aria-selected={current}
                aria-label={label}
                tabIndex={file.path === stopPath ? 0 : -1}
                onFocus={() => {
                  setFocused({ selected, path: file.path });
                }}
                onClick={() => {
                  onOpen(file.path);
                }}
                className={`flex h-7 w-full items-center gap-2 px-2 text-left ${rowLook(current)} ${rowRing} ${rowReach}`}
              >
                <span aria-hidden className={`size-[5px] flex-none ${dot ? "bg-fg" : ""}`} />
                <span
                  aria-hidden
                  data-testid={`${testId}-letter`}
                  className={`w-[1ch] flex-none font-mono text-[12px] ${letterColours[file.letter] ?? "text-dim"}`}
                >
                  {file.letter}
                </span>
                <span
                  aria-hidden
                  dir="ltr"
                  className="flex min-w-0 flex-1 font-mono text-[12px] whitespace-nowrap [unicode-bidi:isolate]"
                >
                  <ChangedPath path={file.path} />
                </span>
                <ChangedCounts file={file} testId={`${testId}-counts`} />
              </button>
            </li>
          );
        })}
      </ul>
      {tips.tip}
      {more > 0 && (
        <p data-testid="changes-more" className="px-3 pt-2 text-[12px] text-dim">
          {moreSentence(more)}
        </p>
      )}
      {longPaths > 0 && (
        <p data-testid="changes-long-paths" className="px-3 pt-2 text-[12px] text-dim">
          {longPathsSentence(longPaths)}
        </p>
      )}
      {untrackedLeftOut && (
        <p data-testid="changes-left-out" className="px-3 pt-2 text-[12px] text-dim">
          {leftOutSentence}
        </p>
      )}
    </div>
  );
}
