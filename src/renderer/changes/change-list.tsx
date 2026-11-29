import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { ChangedFile } from "../../shared/bridge-contract.ts";
import { folderOf } from "../../shared/folder-order.ts";
import { rowLook, rowReach, rowRing } from "../ui/row-look.ts";
import { useListTooltip } from "../ui/tooltip.tsx";
import { visibleText } from "../../shared/visible-text.ts";
import { VisibleName } from "../ui/visible-name.tsx";
import { ChangedCounts } from "./changed-path.tsx";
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

interface FolderGroup {
  folder: string;
  files: { file: ChangedFile; index: number }[];
}

function folderGroups(files: readonly ChangedFile[]): FolderGroup[] {
  const groups: FolderGroup[] = [];
  files.forEach((file, index) => {
    const folder = folderOf(file.path);
    const last = groups.at(-1);
    if (last?.folder === folder) last.files.push({ file, index });
    else groups.push({ folder, files: [{ file, index }] });
  });
  return groups;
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
  const list = useRef<HTMLDivElement>(null);
  const seen = useRef(selected);
  useEffect(() => {
    if (seen.current === selected) return;
    seen.current = selected;
    list.current?.querySelector("[aria-selected='true']")?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const [focused, setFocused] = useState({ selected, path: selected });
  if (focused.selected !== selected) setFocused({ selected, path: selected });
  const stop = [focused.path, selected].find((path) => files.some((file) => file.path === path));
  const stopPath = stop ?? files[0]?.path;
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const rows = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
    const at = rows.findIndex((row) => row === document.activeElement);
    const target = at === -1 ? undefined : targetRow(event.key, at, rows.length - 1);
    if (target === undefined) return;
    event.preventDefault();
    rows[target]?.focus();
  };
  return (
    <>
      <div
        ref={list}
        data-testid="changes-list"
        role="listbox"
        aria-label="Changed files"
        aria-keyshortcuts="j k n p"
        onKeyDown={move}
        {...tips.events}
      >
        {folderGroups(files).map((group) => {
          const name = group.folder === "" ? "Top level" : group.folder;
          return (
            <div
              key={group.folder}
              role="group"
              aria-label={visibleText(name)}
              data-testid="changes-folder"
              className="px-1"
            >
              <div
                aria-hidden="true"
                className="flex h-6 items-end overflow-hidden px-2 pb-[2px] text-[11.5px] whitespace-nowrap text-dim"
              >
                <span className="truncate [direction:rtl]">
                  <span dir="ltr" className="[unicode-bidi:isolate]">
                    <VisibleName text={name} />
                  </span>
                </span>
              </div>
              {group.files.map(({ file, index }) => {
                const current = file.path === selected;
                const testId = `changes-file-${String(index)}`;
                const dot = unopened(file);
                const label = `${rowName(file)}${dot ? unopenedWords : ""}`;
                return (
                  <button
                    key={file.path}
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
                      className="min-w-0 flex-1 truncate font-mono text-[12px] text-fg [unicode-bidi:isolate]"
                    >
                      <VisibleName text={file.path.slice(group.folder.length)} />
                    </span>
                    <ChangedCounts file={file} testId={`${testId}-counts`} />
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
      {tips.tip}
      {more > 0 && (
        <p data-testid="changes-more" className="px-4 pt-2 text-[12px] text-dim">
          {moreSentence(more)}
        </p>
      )}
      {longPaths > 0 && (
        <p data-testid="changes-long-paths" className="px-4 pt-2 text-[12px] text-dim">
          {longPathsSentence(longPaths)}
        </p>
      )}
      {untrackedLeftOut && (
        <p data-testid="changes-left-out" className="px-4 pt-2 text-[12px] text-dim">
          {leftOutSentence}
        </p>
      )}
    </>
  );
}
