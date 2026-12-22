import { type Dispatch, type SetStateAction, useMemo } from "react";
import { flushSync } from "react-dom";
import type { AgentKey, WorkspaceRef } from "../../../shared/bridge-contract.ts";
import type { AgentChoice } from "../../agents/agent-choices.ts";
import type { PaletteMode } from "../../palette/palette.tsx";
import { tabLimitSentence, type Sessions } from "../../sessions/use-sessions.ts";
import type { Notify } from "../../ui/toast.tsx";
import { focusColumn } from "../focus-column.ts";
import type { CommandSpec } from "./guarded.ts";

interface StartCommandsInput {
  sessionHere: WorkspaceRef | undefined;
  canStartHere: boolean;
  agentHere: AgentChoice;
  choicesHere: readonly AgentChoice[];
  openSession: Sessions["open"];
  openTerminal: Sessions["openTerminal"];
  select: (ref: WorkspaceRef) => void;
  showSessions: () => void;
  setPalette: Dispatch<SetStateAction<PaletteMode | null>>;
  notify: Notify;
}

export function useStartCommands({
  sessionHere,
  canStartHere,
  agentHere,
  choicesHere,
  openSession,
  openTerminal,
  select,
  showSessions,
  setPalette,
  notify,
}: StartCommandsInput): readonly CommandSpec[] {
  return useMemo(() => {
    const newSession = (agent: AgentKey) => () => {
      if (sessionHere === undefined) return;
      if (openSession(sessionHere, agent, false)) setPalette(null);
      else notify(tabLimitSentence, "error");
    };
    return [
      {
        id: "session.new",
        title: `New ${agentHere.name} session`,
        shortcut: { key: "t" },
        available: sessionHere !== undefined && canStartHere,
        run: newSession(agentHere.agent),
      },
      ...choicesHere.map(({ agent, name }) => ({
        id: `agent.${agent}` as const,
        title: `Start ${name}`,
        available: sessionHere !== undefined && canStartHere,
        run: newSession(agent),
      })),
      {
        id: "terminal.open",
        title: "Open the terminal",
        available: sessionHere !== undefined && canStartHere,
        run: () => {
          if (sessionHere === undefined) return;
          if (!openTerminal(sessionHere)) {
            notify(tabLimitSentence, "error");
            return;
          }
          flushSync(() => {
            setPalette(null);
            showSessions();
            select(sessionHere);
          });
          focusColumn(
            "column-centre",
            '[data-testid="restart-terminal"], [data-testid="terminal"]:not(:has([data-testid="restart-terminal"])) textarea',
          );
        },
      },
    ];
  }, [
    sessionHere,
    canStartHere,
    agentHere,
    choicesHere,
    openSession,
    openTerminal,
    select,
    showSessions,
    setPalette,
    notify,
  ]);
}
