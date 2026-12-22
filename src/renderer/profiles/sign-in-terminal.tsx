import { useEffect, useRef, useState } from "react";
import {
  bridgeLimits,
  type BridgeRequest,
  type SessionEnding,
} from "../../shared/bridge-contract.ts";
import { textChunks } from "../../shared/text-chunks.ts";
import { invoke, subscribe } from "../bridge/bridge-client.ts";
import { linkFollow } from "../terminal/link-follow.ts";
import { printedIn } from "./printed-text.ts";
import { newTerminal } from "../terminal/new-terminal.ts";
import { PasteDialog } from "../terminal/paste-dialog.tsx";
import {
  checkedPasteChars,
  endedPaste,
  longPaste,
  pastedText,
  shellPaste,
} from "../terminal/pasted-text.ts";
import { followLine, reconnecting } from "../terminal/terminal-line.ts";
import { opensLink, tookCopy } from "../terminal/terminal-keys.ts";
import { terminalTheme } from "../terminal/terminal-theme.ts";
import { Button } from "../ui/button.tsx";
import { onThemeChange } from "../ui/shown-theme.ts";
import type { Notify } from "../ui/toast.tsx";

type StartRequest = BridgeRequest<"terminal.start">;
type SignIn =
  | Pick<Extract<StartRequest, { program: "sign-in" }>, "program" | "profile" | "tool">
  | Pick<Extract<StartRequest, { program: "cloud-github" }>, "program" | "copy">
  | Pick<Extract<StartRequest, { program: "cloud-base" }>, "program">;
interface TerminalWords {
  opening: string;
  ended: string;
  stopped: string;
}
interface SignInTerminalProps {
  signIn: SignIn;
  words?: TerminalWords;
  onDone: () => void;
  onClose: () => void;
  onAskLink: (address: string) => void;
  onCopyCode?: ((printed: string) => void) | undefined;
  notify: Notify;
}

const signInRows = 12;
const signInWords: TerminalWords = {
  opening: "Opening the sign-in",
  ended: "The sign-in ended.",
  stopped: "The sign-in stopped before it finished. Nothing changed, so try it again.",
};

function endedWith(words: TerminalWords, ending: SessionEnding): string {
  return ending === "ended" ? words.ended : words.stopped;
}

export function SignInTerminal({
  signIn,
  words = signInWords,
  onDone,
  onClose,
  onAskLink,
  onCopyCode,
  notify,
}: SignInTerminalProps) {
  const host = useRef<HTMLDivElement>(null);
  const printed = useRef<() => string>(() => "");
  const outward = useRef({ onDone, onAskLink, notify });
  const [notice, setNotice] = useState<string | undefined>(words.opening);
  const [asked] = useState(signIn);
  const [said] = useState(words);
  const [pasting, setPasting] = useState<{ text: string; paste: () => void } | null>(null);

  useEffect(() => {
    outward.current = { onDone, onAskLink, notify };
  }, [onDone, onAskLink, notify]);

  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    const id = crypto.randomUUID();
    const { terminal, fit } = newTerminal((event, text) => {
      const step = linkFollow(text, opensLink(event));
      if (step === null) return;
      const { onAskLink: ask, notify: tell } = outward.current;
      if ("ask" in step) ask(step.ask);
      else tell(step.refuse, "error");
    });
    terminal.open(element);
    printed.current = () => printedIn(terminal);
    const width = () => (element.clientWidth === 0 ? undefined : fit.proposeDimensions()?.cols);
    terminal.resize(width() ?? terminal.cols, signInRows);
    let cols = terminal.cols;
    let current = true;
    const end = (sentence: string) => {
      terminal.options.cursorInactiveStyle = "none";
      terminal.options.disableStdin = true;
      setNotice(sentence);
    };
    const stopData = subscribe("terminal.data", ({ id: from, data }) => {
      if (from !== id) return;
      terminal.write(data, () => {
        void invoke("terminal.ack", { id, chars: data.length });
      });
    });
    const stopExit = subscribe("terminal.exit", ({ id: from, ending }) => {
      if (from !== id) return;
      end(endedWith(said, ending));
      outward.current.onDone();
    });
    const stopLine = followLine(id, ({ dropped }) => {
      if (dropped) setNotice(reconnecting);
      else setNotice((now) => (now === reconnecting ? undefined : now));
    });
    let queue: Promise<unknown> = invoke("terminal.start", {
      id,
      ...asked,
      cols,
      rows: signInRows,
    }).then((result) => {
      if (!current) return;
      if (result.ok) setNotice((now) => (now === said.opening ? undefined : now));
      else end(result.error.message);
    });
    const input = terminal.onData((data) => {
      for (const chunk of textChunks(data, bridgeLimits.terminalWriteChars)) {
        queue = queue.then(() => invoke("terminal.write", { id, data: chunk }));
      }
    });
    const pasteClipboard = (event: ClipboardEvent) => {
      const data = event.clipboardData;
      if (data === null) return;
      event.preventDefault();
      event.stopPropagation();
      const raw = data.getData("text/plain");
      if (asked.program !== "cloud-base") {
        terminal.paste(pastedText(raw));
        return;
      }
      const { text, asks } = shellPaste(raw);
      if (text === "" || terminal.options.disableStdin === true) return;
      if (!asks) terminal.paste(text);
      else if (text.length > checkedPasteChars) outward.current.notify(longPaste, "error");
      else {
        const paste = () => {
          if (current && terminal.options.disableStdin !== true) terminal.paste(text);
          else outward.current.notify(endedPaste, "error");
        };
        setPasting({ text, paste });
      }
    };
    element.addEventListener("paste", pasteClipboard, true);
    terminal.attachCustomKeyEventHandler((event) => !tookCopy(event, terminal));
    const observer = new ResizeObserver(() => {
      const next = width();
      if (next === undefined || next === cols) return;
      cols = next;
      terminal.resize(cols, signInRows);
      queue = queue.then(() => invoke("terminal.resize", { id, cols, rows: signInRows }));
    });
    observer.observe(element);
    const stopTheme = onThemeChange(() => {
      terminal.options.theme = terminalTheme();
    });
    if (document.activeElement?.closest("[data-keeps-focus]") == null) terminal.focus();
    return () => {
      current = false;
      element.removeEventListener("paste", pasteClipboard, true);
      observer.disconnect();
      stopTheme();
      input.dispose();
      stopData();
      stopExit();
      stopLine();
      void invoke("terminal.close", { id });
      terminal.dispose();
    };
  }, [asked, said]);

  return (
    <div data-testid="sign-in-terminal" className="flex flex-col gap-2">
      <div className="rounded-[8px] border border-line bg-bg p-2">
        <div ref={host} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <p role="status" className="min-w-0 flex-1 text-[13px] text-fg2">
          {notice}
        </p>
        {onCopyCode !== undefined && (
          <Button
            testId="copy-sign-in-code"
            size="small"
            onClick={() => {
              onCopyCode(printed.current());
            }}
          >
            Copy the code
          </Button>
        )}
        <Button testId="close-sign-in" variant="secondary" size="small" onClick={onClose}>
          Close
        </Button>
      </div>
      {pasting !== null && (
        <PasteDialog
          text={pasting.text}
          returnFocusTo="close-sign-in"
          onClose={() => {
            setPasting(null);
          }}
          onConfirm={() => {
            pasting.paste();
            setPasting(null);
          }}
        />
      )}
    </div>
  );
}
