import type { Terminal } from "@xterm/xterm";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  bridgeLimits,
  type AgentKey,
  type SessionEnding,
  type WorkspaceRef,
} from "../../shared/bridge-contract.ts";
import { textChunks } from "../../shared/text-chunks.ts";
import { isCustomAgent } from "../agents/agent-choices.ts";
import { invoke, subscribe } from "../bridge/bridge-client.ts";
import { titleName } from "../../shared/title-name.ts";
import type { Program } from "../sessions/session-names.ts";
import { Button } from "../ui/button.tsx";
import { DropTarget, useFileDrop } from "../ui/file-drop.tsx";
import { onThemeChange } from "../ui/shown-theme.ts";
import type { Notify } from "../ui/toast.tsx";
import { droppedPaths } from "./dropped-paths.ts";
import { gpuRenderer } from "./gpu-renderer.ts";
import { createHeldKeyGate } from "./held-keys.ts";
import { linkFollow } from "./link-follow.ts";
import { newTerminal } from "./new-terminal.ts";
import { checkedPasteChars, endedPaste, longPaste, pastedText, shellPaste } from "./pasted-text.ts";
import { followLine, reconnecting } from "./terminal-line.ts";
import {
  imagePasteSequence,
  isShiftEnter,
  newlineSequence,
  opensLink,
  tookCopy,
} from "./terminal-keys.ts";
import { terminalTheme } from "./terminal-theme.ts";
import { TerminalWaiting } from "./terminal-waiting.tsx";

export interface PromptTarget {
  paste: (text: string) => void;
  bracketed: () => boolean;
  focus: () => void;
}

interface TerminalViewProps {
  terminalId: string;
  program: Program;
  agent: AgentKey | null;
  agentName: string;
  workspace: WorkspaceRef;
  resume: boolean;
  firstMessage: string | undefined;
  note: string | undefined;
  shown: boolean;
  focused: boolean;
  slot: HTMLElement | null;
  onRestart: () => void;
  onReconnect: (() => void) | undefined;
  isAway: boolean;
  onStarted: () => void;
  onRefused: () => void;
  onTitle: (title: string | null) => void;
  onMissing: (sentence: string) => void;
  onAskLink: (address: string) => void;
  onAskPaste: (text: string, paste: () => void) => void;
  onFocusTarget: (id: string, target: PromptTarget) => () => void;
  notify: Notify;
}

const dropLimit = 20;
const resizeSettleMs = 100;
const titleSettleMs = 250;
const dropPathChars = 4096;
const tooManyFiles = "Drop up to 20 files at a time.";
const unreadableFile = "Satellite couldn't read where that file came from.";
const unsafePath =
  "Satellite can't type a path that holds a line break or another control character.";

function launchOf(agent: AgentKey | null, resume: boolean, firstMessage: string | undefined) {
  if (agent === null) return { program: "shell" } as const;
  return isCustomAgent(agent)
    ? ({ program: "custom", agent, resume, firstMessage } as const)
    : ({ program: agent, resume, firstMessage } as const);
}

const disconnected = "This session's connection closed. Reconnect to pick it up.";

function endingsOf(name: string): Record<SessionEnding, string> {
  return {
    ended: `${name} ended.`,
    unexpected: `${name} stopped unexpectedly. The workspace and its changes are safe.`,
    "resume-failed": `${name} couldn't resume that session, so Satellite let it go. Start a new one.`,
  };
}

function shows(terminal: Terminal): boolean {
  const buffer = terminal.buffer.active;
  for (let row = 0; row < terminal.rows; row += 1) {
    const text = buffer.getLine(buffer.viewportY + row)?.translateToString(true) ?? "";
    if (text.trim() !== "") return true;
  }
  return false;
}

function holdsOnlyFiles(data: DataTransfer | null): boolean {
  if (data === null || data.types.includes("text/plain")) return false;
  return [...data.items].some((item) => item.kind === "file");
}

export function TerminalView({
  terminalId,
  program,
  agent,
  agentName,
  workspace,
  resume,
  firstMessage,
  note,
  shown,
  focused,
  slot,
  onRestart,
  onReconnect,
  isAway,
  onStarted,
  onRefused,
  onTitle,
  onMissing,
  onAskLink,
  onAskPaste,
  onFocusTarget,
  notify,
}: TerminalViewProps) {
  const { projectId, workspace: key } = workspace;
  const host = useRef<HTMLDivElement>(null);
  const [holder] = useState(() => {
    const element = document.createElement("div");
    element.className = "absolute inset-0";
    return element;
  });
  const pane = useRef<HTMLDivElement>(null);
  const show = useRef<() => void>(undefined);
  const hide = useRef<() => void>(undefined);
  const wake = useRef<() => void>(undefined);
  const prompt = useRef<PromptTarget>(undefined);
  const noticedNow = useRef(false);
  const outward = useRef({
    onAskLink,
    onAskPaste,
    notify,
    onMissing,
    onStarted,
    onRefused,
    onTitle,
  });
  const [notice, setNotice] = useState<string>();
  const [isCut, setIsCut] = useState(false);
  const [isDown, setIsDown] = useState(false);
  const [waiting, setWaiting] = useState(true);
  const noticed = notice !== undefined;
  const shell = program === "shell";
  const plain = shell || program === "custom";
  const name = shell ? "The terminal" : agentName;
  const endingOf = endingsOf(name);
  const said = notice ?? (isDown ? reconnecting : note);

  useEffect(() => {
    const element = holder;
    const follow = (event: MouseEvent, text: string) => {
      const step = linkFollow(text, opensLink(event));
      if (step === null) return;
      const { onAskLink: ask, notify: tell } = outward.current;
      if ("ask" in step) ask(step.ask);
      else tell(step.refuse, "error");
    };
    const { terminal, fit } = newTerminal(follow);
    terminal.open(element);
    const fitted = () => {
      if (element.clientWidth === 0 || element.clientHeight === 0) return false;
      fit.fit();
      return true;
    };
    fitted();
    let sent = { cols: terminal.cols, rows: terminal.rows };

    let title: string | null = null;
    let titleTimer = 0;
    const titles = terminal.onTitleChange((next) => {
      if (program === "shell" || program === "custom" || program === "grok") return;
      const named = titleName(next, program);
      if (named === undefined) return;
      title = named;
      if (titleTimer !== 0) return;
      titleTimer = window.setTimeout(() => {
        titleTimer = 0;
        outward.current.onTitle(title);
      }, titleSettleMs);
    });
    let drawn = false;
    const stopData = subscribe("terminal.data", ({ id, data }) => {
      if (id !== terminalId) return;
      terminal.write(data, () => {
        void invoke("terminal.ack", { id, chars: data.length });
        if (drawn || !shows(terminal)) return;
        drawn = true;
        setWaiting(false);
      });
    });
    const end = (sentence: string) => {
      setWaiting(false);
      terminal.options.cursorInactiveStyle = "none";
      terminal.options.disableStdin = true;
      setNotice(sentence);
    };
    const stopExit = subscribe("terminal.exit", ({ id, ending }) => {
      if (id !== terminalId) return;
      setIsCut(true);
      end(endingsOf(name)[ending]);
    });
    const stopLine = followLine(terminalId, ({ open, dropped }) => {
      terminal.options.disableStdin = !open;
      setIsDown(dropped);
    });
    let current = true;
    let queue: Promise<unknown> = invoke("terminal.start", {
      id: terminalId,
      workspace: { projectId, workspace: key },
      cols: sent.cols,
      rows: sent.rows,
      ...launchOf(agent, resume, firstMessage),
    }).then((result) => {
      if (!current) return;
      if (result.ok) {
        if (result.value.windowsPty !== null) terminal.options.windowsPty = result.value.windowsPty;
        if (result.value.driven) Object.assign(element, { terminal });
        outward.current.onStarted();
        return;
      }
      if (result.error.code === "tool-missing") {
        setWaiting(false);
        outward.current.onMissing(result.error.message);
        return;
      }
      end(result.error.message);
      outward.current.onRefused();
    });
    const send = (data: string) => {
      if (terminal.options.disableStdin === true) return;
      for (const chunk of textChunks(data, bridgeLimits.terminalWriteChars)) {
        queue = queue.then(() => invoke("terminal.write", { id: terminalId, data: chunk }));
      }
    };
    const sendSize = () => {
      if (!fitted()) return;
      const { cols, rows } = terminal;
      if (cols === sent.cols && rows === sent.rows) return;
      sent = { cols, rows };
      queue = queue.then(() => invoke("terminal.resize", { id: terminalId, cols, rows }));
    };
    const gpu = gpuRenderer(terminal, (renderer) => {
      element.setAttribute("data-renderer", renderer);
      sendSize();
    });

    const input = terminal.onData(send);
    const typed = () => {
      setWaiting(false);
    };
    element.addEventListener("keydown", typed, { capture: true, once: true });
    element.addEventListener("compositionend", typed, { capture: true, once: true });
    const paste = (text: string) => {
      terminal.paste(pastedText(text));
    };
    const pasteIntoShell = (raw: string) => {
      const open = () => current && terminal.options.disableStdin !== true;
      if (!open()) return;
      const { text, asks } = shellPaste(raw);
      if (text === "") return;
      if (!asks) {
        terminal.paste(text);
        return;
      }
      const { onAskPaste: ask, notify: tell } = outward.current;
      if (text.length > checkedPasteChars) {
        tell(longPaste, "error");
        return;
      }
      ask(text, () => {
        if (open()) terminal.paste(text);
        else outward.current.notify(endedPaste, "error");
      });
    };
    const pasteClipboard = (event: ClipboardEvent) => {
      const data = event.clipboardData;
      if (data === null) return;
      event.preventDefault();
      event.stopPropagation();
      if (holdsOnlyFiles(data)) {
        if (program !== "shell" && program !== "custom") send(imagePasteSequence(program));
      } else if (plain) pasteIntoShell(data.getData("text/plain"));
      else paste(data.getData("text/plain"));
    };
    element.addEventListener("paste", pasteClipboard, true);
    const held = createHeldKeyGate();
    const tookFocus = () => {
      held.focused();
    };
    element.addEventListener("focusin", tookFocus);
    terminal.attachCustomKeyEventHandler((event) => {
      if (!held.allows(event)) {
        event.preventDefault();
        return false;
      }
      if (tookCopy(event, terminal)) return false;
      if (plain || !isShiftEnter(event)) return true;
      if (event.type === "keydown") send(newlineSequence);
      return false;
    });

    let settle = 0;
    const refit = () => {
      window.clearTimeout(settle);
      settle = window.setTimeout(sendSize, resizeSettleMs);
    };
    const observer = new ResizeObserver(refit);
    observer.observe(element);
    let scale = matchMedia(`(resolution: ${String(devicePixelRatio)}dppx)`);
    const rescaled = () => {
      scale.removeEventListener("change", rescaled);
      scale = matchMedia(`(resolution: ${String(devicePixelRatio)}dppx)`);
      scale.addEventListener("change", rescaled);
      refit();
    };
    scale.addEventListener("change", rescaled);
    const sight = new IntersectionObserver((entries) => {
      if (entries.at(-1)?.isIntersecting !== true || !element.checkVisibility()) return;
      gpu.take();
      sendSize();
    });
    sight.observe(element);
    show.current = () => {
      if (document.activeElement?.closest("[data-keeps-focus]") != null) return;
      if (!noticedNow.current) terminal.focus();
      else if (pane.current?.contains(document.activeElement) === false) pane.current.focus();
    };
    wake.current = gpu.wake;
    hide.current = () => {
      gpu.rest();
      sight.unobserve(element);
      sight.observe(element);
    };
    prompt.current = {
      paste,
      bracketed: () => terminal.modes.bracketedPasteMode,
      focus: () => {
        terminal.focus();
      },
    };

    const stopTheme = onThemeChange(() => {
      terminal.options.theme = terminalTheme();
      gpu.forget();
    });

    return () => {
      current = false;
      show.current = undefined;
      hide.current = undefined;
      wake.current = undefined;
      prompt.current = undefined;
      element.removeEventListener("paste", pasteClipboard, true);
      element.removeEventListener("focusin", tookFocus);
      stopTheme();
      observer.disconnect();
      sight.disconnect();
      scale.removeEventListener("change", rescaled);
      window.clearTimeout(settle);
      window.clearTimeout(titleTimer);
      titles.dispose();
      input.dispose();
      element.removeEventListener("keydown", typed, true);
      element.removeEventListener("compositionend", typed, true);
      stopData();
      stopExit();
      stopLine();
      gpu.end();
      void invoke("terminal.close", { id: terminalId });
    };
  }, [holder, terminalId, program, plain, agent, name, projectId, key, resume, firstMessage]);

  const dropZone = useCallback(
    (target: Node) =>
      !noticed && !plain && (pane.current?.contains(target) === true || holder.contains(target))
        ? "prompt"
        : null,
    [noticed, plain, holder],
  );
  const dropFiles = useCallback(
    (files: File[]) => {
      if (files.length === 0) return;
      if (files.length > dropLimit) {
        notify(tooManyFiles, "error");
        return;
      }
      const paths = files.map((file) => window.satellite.pathForFile(file));
      if (paths.some((path) => path === "" || path.length > dropPathChars)) {
        notify(unreadableFile, "error");
        return;
      }
      const typed = droppedPaths(paths);
      if (typed === null) {
        notify(unsafePath, "error");
        return;
      }
      prompt.current?.paste(typed);
      prompt.current?.focus();
    },
    [notify],
  );
  const filesOver = useFileDrop(dropZone, dropFiles) !== null;

  useEffect(() => {
    noticedNow.current = noticed;
  }, [noticed]);

  useEffect(() => {
    if (noticed && isAway) onReconnect?.();
  }, [noticed, isAway, onReconnect]);

  useEffect(() => {
    const target = prompt.current;
    if (noticed || plain || target === undefined) return;
    return onFocusTarget(terminalId, target);
  }, [terminalId, plain, projectId, key, resume, noticed, onFocusTarget]);

  useEffect(() => {
    outward.current = {
      onAskLink,
      onAskPaste,
      notify,
      onMissing,
      onStarted,
      onRefused,
      onTitle,
    };
  }, [onAskLink, onAskPaste, notify, onMissing, onStarted, onRefused, onTitle]);

  useLayoutEffect(() => {
    const place = slot ?? host.current;
    if (place !== null && holder.parentElement !== place) place.append(holder);
  }, [holder, slot]);

  useLayoutEffect(() => {
    if (shown || slot !== null) return;
    hide.current?.();
    return () => {
      wake.current?.();
    };
  }, [shown, slot]);

  useEffect(() => {
    if (slot !== null) prompt.current?.focus();
  }, [slot]);

  useEffect(() => {
    if (shown && focused) show.current?.();
  }, [shown, focused]);

  return (
    <div
      ref={pane}
      tabIndex={-1}
      data-testid={shown ? (focused ? "terminal" : "terminal-tile") : undefined}
      className="relative flex min-h-0 flex-1 flex-col bg-bg p-2 focus:outline-none"
    >
      <div ref={host} className="relative min-h-0 flex-1" />
      {waiting &&
        createPortal(
          <TerminalWaiting
            sentence={
              shell ? "Opening the terminal…" : `${resume ? "Resuming" : "Starting"} ${agentName}…`
            }
          />,
          holder,
        )}
      {filesOver &&
        !noticed &&
        (slot === null ? (
          <DropTarget label={`Drop to add to ${agentName}'s prompt`} testId="drop-prompt" />
        ) : (
          createPortal(
            <DropTarget label={`Drop to add to ${agentName}'s prompt`} testId="drop-prompt" />,
            slot,
          )
        ))}
      {shown && (
        <div className={`flex flex-col gap-2 px-1 ${said === undefined ? "" : "pt-2"}`}>
          <div className="flex flex-wrap items-center gap-3">
            <p
              role="status"
              data-testid={focused ? "terminal-notice" : undefined}
              className="text-[13px] text-fg2"
            >
              {isCut && onReconnect !== undefined ? disconnected : said}
            </p>
            {noticed && focused && (
              <Button
                testId={shell ? "restart-terminal" : "start-session"}
                onClick={onReconnect ?? onRestart}
                autoFocus={notice === endingOf.ended}
              >
                {onReconnect !== undefined
                  ? "Reconnect"
                  : shell
                    ? "Open a new terminal"
                    : `Start ${agentName}`}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
