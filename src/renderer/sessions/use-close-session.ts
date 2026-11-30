import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { invoke } from "../bridge/bridge-client.ts";
import { asksToClose, unknownFacts, type CloseFacts } from "./close-question.ts";
import type { Sessions, SessionTab } from "./use-sessions.ts";

interface CloseQuestion {
  tab: SessionTab;
  facts: CloseFacts;
}
interface CloseSession {
  ask: (key: string) => void;
  checking: ReadonlySet<string>;
  question: CloseQuestion | null;
  cancel: () => void;
  confirm: () => void;
}

export function useCloseSession({ all, close }: Pick<Sessions, "all" | "close">): CloseSession {
  const [checking, setChecking] = useState<ReadonlySet<string>>(new Set());
  const [questions, setQuestions] = useState<readonly CloseQuestion[]>([]);
  const tabs = useRef(all);
  const asked = useRef(new Set<string>());
  useLayoutEffect(() => {
    tabs.current = all;
  }, [all]);
  const ask = useCallback(
    (key: string) => {
      const tab = tabs.current.find((open) => open.key === key);
      if (tab === undefined) return;
      const { terminalId } = tab;
      if (tab.status === "stopped") {
        close(key);
        return;
      }
      if (asked.current.has(terminalId)) return;
      asked.current.add(terminalId);
      setChecking(new Set(asked.current));
      void invoke("sessions.closing", { id: terminalId }).then((result) => {
        asked.current.delete(terminalId);
        setChecking(new Set(asked.current));
        if (!tabs.current.some((open) => open.terminalId === terminalId)) return;
        const facts = result.ok ? result.value : unknownFacts;
        if (!asksToClose(facts)) {
          close(key);
          return;
        }
        setQuestions((current) => [
          ...current.filter(
            (other) =>
              other.tab.terminalId !== terminalId &&
              tabs.current.some((open) => open.terminalId === other.tab.terminalId),
          ),
          { tab, facts },
        ]);
      });
    },
    [close],
  );
  const question =
    questions.find(({ tab }) => all.some((open) => open.terminalId === tab.terminalId)) ?? null;
  const shown = question?.tab.terminalId;
  const cancel = useCallback(() => {
    setQuestions((current) => current.filter(({ tab }) => tab.terminalId !== shown));
  }, [shown]);
  const confirm = () => {
    cancel();
    if (question !== null) close(question.tab.key);
  };
  return { ask, checking, question, cancel, confirm };
}
