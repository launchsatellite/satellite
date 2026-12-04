import { useEffect, useRef, useState } from "react";
import { bridgeLimits, type SessionEnding } from "../../shared/bridge-contract.ts";
import type { ProfileTool } from "../../shared/profiles.ts";
import { textChunks } from "../../shared/text-chunks.ts";
import { invoke, subscribe } from "../bridge/bridge-client.ts";
import { newTerminal } from "../terminal/new-terminal.ts";
import { terminalTheme } from "../terminal/terminal-theme.ts";
import { Button } from "../ui/button.tsx";
import { onThemeChange } from "../ui/shown-theme.ts";

interface SignInTerminalProps {
  profileId: string;
  tool: ProfileTool;
  onDone: () => void;
}

const signInRows = 12;
const stopped = "The sign-in stopped before it finished. Nothing changed, so try it again.";
const endings: Record<SessionEnding, string> = {
  ended: "The sign-in ended.",
  unexpected: stopped,
  "resume-failed": stopped,
};

export function SignInTerminal({ profileId, tool, onDone }: SignInTerminalProps) {
  const host = useRef<HTMLDivElement>(null);
  const done = useRef(onDone);
  const [notice, setNotice] = useState<string>();

  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    const id = crypto.randomUUID();
    const { terminal, fit } = newTerminal();
    terminal.open(element);
    const width = () => fit.proposeDimensions()?.cols ?? terminal.cols;
    terminal.resize(width(), signInRows);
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
      end(endings[ending]);
      done.current();
    });
    let queue: Promise<unknown> = invoke("terminal.start", {
      id,
      program: "sign-in",
      profile: profileId,
      tool,
      cols,
      rows: signInRows,
    }).then((result) => {
      if (current && !result.ok) end(result.error.message);
    });
    const input = terminal.onData((data) => {
      for (const chunk of textChunks(data, bridgeLimits.terminalWriteChars)) {
        queue = queue.then(() => invoke("terminal.write", { id, data: chunk }));
      }
    });
    const observer = new ResizeObserver(() => {
      const next = width();
      if (next === cols) return;
      cols = next;
      terminal.resize(cols, signInRows);
      queue = queue.then(() => invoke("terminal.resize", { id, cols, rows: signInRows }));
    });
    observer.observe(element);
    const stopTheme = onThemeChange(() => {
      terminal.options.theme = terminalTheme();
    });
    terminal.focus();
    return () => {
      current = false;
      observer.disconnect();
      stopTheme();
      input.dispose();
      stopData();
      stopExit();
      void invoke("terminal.close", { id });
      terminal.dispose();
    };
  }, [profileId, tool]);

  return (
    <div data-testid="sign-in-terminal" className="flex flex-col gap-2">
      <div className="rounded-[8px] border border-line bg-bg p-2">
        <div ref={host} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <p role="status" className="min-w-0 flex-1 text-[13px] text-fg2">
          {notice}
        </p>
        <Button testId="close-sign-in" variant="secondary" size="small" onClick={onDone}>
          Close
        </Button>
      </div>
    </div>
  );
}
