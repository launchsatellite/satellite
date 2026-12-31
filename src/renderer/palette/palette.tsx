import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { WorkspaceRef } from "../../shared/bridge-contract.ts";
import type { Command } from "../commands/command-registry.ts";
import { commandShortcut, useCommands } from "../commands/commands-context.tsx";
import { DialogShell } from "../ui/dialog.tsx";
import { Icon } from "../ui/icon.tsx";
import { KeyHint } from "../ui/key-hint.tsx";
import { pixelLabel } from "../sessions/session-pixel.ts";
import { rowLook } from "../ui/row-look.ts";
import { StatusPixel, type PixelState } from "../ui/status-pixel.tsx";
import { Tooltip } from "../ui/tooltip.tsx";
import { withUniqueTestIds } from "../ui/unique-test-ids.ts";
import { visibleLabel } from "../ui/visible-name.tsx";
import { rankMatches } from "../../shared/fuzzy-match.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { FileIcon, useIcons, type LoadedIcons } from "../files/file-icon.tsx";
import { findSentence, typeAFileNameSentence } from "../files/file-words.ts";
import type { FileSearch } from "../files/use-file-search.ts";

export type PaletteMode = "commands" | "switcher" | "files";

export interface SwitcherItem {
  ref: WorkspaceRef;
  label: string;
  testKey: string;
  project: string;
  parent?: string;
  pixel: PixelState;
}

interface PaletteProps {
  mode: PaletteMode;
  onClose: () => void;
  switcher: readonly SwitcherItem[];
  onOpenWorkspace: (ref: WorkspaceRef) => void;
  files: FileSearch;
  onOpenFile: (path: string) => void;
  onQuery: (query: string) => void;
}
interface PaletteOption {
  key: string;
  testId: string;
  title: string;
  hint?: string;
  detail?: string;
  pixel?: PixelState;
  path?: string;
  run: () => void;
}

const queryLimit = 200;
const everything = 1000;
const activeRow = "outline-1 -outline-offset-1 outline-accent";
const copy = {
  commands: {
    label: "Command menu",
    placeholder: "Type a command or a workspace",
    group: "Workspaces and commands",
    action: "Run",
  },
  switcher: {
    label: "Go to a workspace",
    placeholder: "Type part of a workspace or project name",
    group: "Workspaces",
    action: "Open",
  },
  files: {
    label: "Open a file by name",
    placeholder: "Type part of a file name",
    group: "Files",
    action: "Open",
  },
};

function commandOptions(
  query: string,
  commands: readonly Command[],
  switcher: readonly SwitcherItem[],
  onOpenWorkspace: (ref: WorkspaceRef) => void,
): PaletteOption[] {
  const listed = commands
    .filter((command) => command.available && command.id !== "palette.commands")
    .map((command) => ({
      match: command.title,
      option: {
        key: command.id,
        testId: `command-${command.id.replaceAll(".", "-")}`,
        title: command.title,
        hint: commandShortcut(command),
        run: command.run,
      },
    }));
  const places = switcherOptions(switcher, onOpenWorkspace);
  return rankMatches(query, [...places, ...listed], (entry) => entry.match, everything).map(
    (entry) => entry.option,
  );
}

function switcherOptions(
  switcher: readonly SwitcherItem[],
  onOpenWorkspace: (ref: WorkspaceRef) => void,
): { match: string; option: PaletteOption }[] {
  const options = withUniqueTestIds(
    switcher.map((item) => ({
      key: `${item.ref.projectId}/${item.ref.workspace}`,
      testId: `switch-${item.project}-${item.testKey}`,
      title: visibleLabel(item.label),
      detail: visibleText(
        item.parent === undefined ? item.project : `${item.project} · ${item.parent}`,
      ),
      pixel: item.pixel,
      match: `${item.label} ${item.project} ${item.parent ?? ""}`,
      run: () => {
        onOpenWorkspace(item.ref);
      },
    })),
  );
  return options.map(({ match, ...option }) => ({ match, option }));
}

function fileOptions(
  paths: readonly string[],
  onOpenFile: (path: string) => void,
): PaletteOption[] {
  return paths.map((path, index) => {
    const at = path.lastIndexOf("/");
    return {
      key: path,
      testId: `file-result-${String(index)}`,
      title: visibleText(path.slice(at + 1)),
      detail: at === -1 ? undefined : visibleText(path.slice(0, at)),
      path,
      run: () => {
        onOpenFile(path);
      },
    };
  });
}

function emptyNote(
  mode: PaletteMode,
  query: string,
  files: FileSearch,
): { testId: string; text: string } | undefined {
  if (mode !== "files") return { testId: "palette-empty", text: "Nothing matches that." };
  if (query === "" || files.state === "idle") {
    return { testId: "palette-note", text: typeAFileNameSentence };
  }
  if (files.query !== query || files.state === "searching") return undefined;
  if (files.state === "found") return { testId: "palette-empty", text: "Nothing matches that." };
  return { testId: "palette-note", text: findSentence(files.state) };
}

function OptionIcon({ icons, path }: { icons: LoadedIcons | undefined; path: string }) {
  return (
    <FileIcon
      icons={icons}
      name={path.slice(path.lastIndexOf("/") + 1)}
      folder={false}
      open={false}
    />
  );
}

function FooterHint({ keys, action }: { keys: string; action: string }) {
  return (
    <span className="inline-flex items-center gap-[5px]">
      <KeyHint keys={keys} />
      {action}
    </span>
  );
}

export function Palette({
  mode,
  onClose,
  switcher,
  onOpenWorkspace,
  files,
  onOpenFile,
  onQuery,
}: PaletteProps) {
  const { commands } = useCommands();
  const icons = useIcons();
  const listId = useId();
  const groupLabelId = useId();
  const input = useRef<HTMLInputElement>(null);
  const release = useRef<() => void>(null);
  const [query, setQuery] = useState("");
  const [activeKey, setActiveKey] = useState<string>();
  const [shownMode, setShownMode] = useState(mode);
  if (shownMode !== mode) {
    setShownMode(mode);
    setQuery("");
    setActiveKey(undefined);
  }
  const [shownPaths, setShownPaths] = useState(files.paths);
  if (shownPaths !== files.paths) {
    setShownPaths(files.paths);
    setActiveKey(undefined);
  }

  useEffect(() => {
    input.current?.focus();
  }, [mode]);

  const options = useMemo(() => {
    if (mode === "commands") return commandOptions(query, commands, switcher, onOpenWorkspace);
    if (mode === "files") return fileOptions(files.paths, onOpenFile);
    return rankMatches(
      query,
      switcherOptions(switcher, onOpenWorkspace),
      (entry) => entry.match,
    ).map((entry) => entry.option);
  }, [mode, query, commands, switcher, onOpenWorkspace, files.paths, onOpenFile]);
  const stale = mode === "files" && (files.query !== query || files.state === "searching");
  const optionId = (index: number) => `${listId}-${String(index)}`;
  const active = options.findIndex((option) => option.key === activeKey);
  const activeOption = options[active];
  const firstOption = options[0];
  if (activeOption === undefined && firstOption !== undefined) setActiveKey(firstOption.key);

  useEffect(() => {
    document
      .getElementById(listId)
      ?.querySelector("[aria-selected='true']")
      ?.scrollIntoView({ block: "nearest" });
  }, [listId, activeKey, active, mode, query, files.paths]);

  const runOption = (option: PaletteOption) => {
    release.current?.();
    onClose();
    option.run();
  };
  const press = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (options.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActiveKey(options[(active + step + options.length) % options.length]?.key);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (activeOption !== undefined && !stale) runOption(activeOption);
    }
  };
  const text = copy[mode];
  const note = emptyNote(mode, query, files);

  return (
    <DialogShell
      testId="palette"
      label={text.label}
      onClose={onClose}
      closable
      release={release}
      className="w-[min(560px,calc(100%-32px))]"
    >
      <div
        onMouseDown={(event) => {
          if (event.target !== input.current) event.preventDefault();
        }}
      >
        <div className="flex h-11 items-center gap-2 border-b border-line px-[14px] text-dim">
          <Icon name="search" />
          <input
            ref={input}
            data-testid="palette-input"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeOption === undefined ? undefined : optionId(active)}
            aria-label={text.label}
            placeholder={text.placeholder}
            spellCheck={false}
            autoComplete="off"
            maxLength={queryLimit}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveKey(undefined);
              if (mode === "files") onQuery(event.target.value);
            }}
            onKeyDown={press}
            className="min-w-0 flex-1 bg-transparent text-[14px] text-fg outline-none placeholder:text-fg/60"
          />
          <KeyHint keys="Esc" />
        </div>
        <div className="max-h-[360px] overflow-y-auto py-[6px] pl-[6px] [scrollbar-gutter:stable]">
          <div id={listId} role="listbox" aria-label={text.group}>
            <div role="group" aria-labelledby={groupLabelId}>
              <div
                id={groupLabelId}
                role="presentation"
                className="px-2 pt-2 pb-1 text-[10px] font-semibold tracking-[0.12em] text-dim uppercase"
              >
                {text.group}
              </div>
              {options.map((option, index) => (
                <Tooltip
                  key={option.key}
                  text={option.path === undefined ? undefined : visibleText(option.path)}
                >
                  <div
                    id={optionId(index)}
                    role="option"
                    aria-selected={index === active}
                    data-testid={option.testId}
                    data-path={option.path}
                    aria-label={option.path === undefined ? undefined : visibleText(option.path)}
                    className={`flex h-8 items-center gap-[9px] px-[9px] text-[13px] font-medium text-fg2 ${index === active ? `${rowLook(true)} ${activeRow}` : "rounded-[6px]"}`}
                    onMouseMove={() => {
                      if (index !== active) setActiveKey(option.key);
                    }}
                    onClick={() => {
                      runOption(option);
                    }}
                  >
                    {option.pixel !== undefined && (
                      <StatusPixel state={option.pixel} size={6} label={pixelLabel(option.pixel)} />
                    )}
                    {option.path !== undefined && <OptionIcon icons={icons} path={option.path} />}
                    <span
                      className={`min-w-0 truncate text-fg ${index === active ? "font-semibold" : ""}`}
                    >
                      {option.title}
                    </span>
                    {option.detail !== undefined && (
                      <span
                        className={`ml-auto max-w-[45%] truncate text-[12px] text-dim ${option.path === undefined ? "flex-none" : "min-w-0 text-left [direction:rtl]"}`}
                      >
                        {option.path === undefined ? (
                          option.detail
                        ) : (
                          <span dir="ltr" className="[unicode-bidi:isolate]">
                            {option.detail}
                          </span>
                        )}
                      </span>
                    )}
                    {option.hint !== undefined && (
                      <span className="ml-auto flex-none">
                        <KeyHint keys={option.hint} />
                      </span>
                    )}
                  </div>
                </Tooltip>
              ))}
            </div>
          </div>
          <div role="status">
            {options.length === 0 && note !== undefined && (
              <p data-testid={note.testId} className="px-[9px] py-2 text-[13px] text-dim">
                {note.text}
              </p>
            )}
          </div>
        </div>
        <div className="flex gap-[14px] border-t border-line px-[14px] py-2 text-[11px] text-dim">
          <FooterHint keys="↑↓" action="Move" />
          <FooterHint keys="↵" action={text.action} />
          <FooterHint keys="Esc" action="Close" />
        </div>
      </div>
    </DialogShell>
  );
}
