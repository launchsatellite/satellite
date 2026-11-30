import type { BridgeHandlers } from "../bridge/registry.ts";
import { boundedCount } from "../processes/bounded-count.ts";
import type { TerminalSessions } from "./terminal-sessions.ts";

interface CloseFactsOptions {
  closeState: TerminalSessions["closeState"];
  countOf: (session: string) => Promise<number | null>;
}

const nothingStops = { midTask: false, unseen: false, processes: 0 };

export function closeFactsHandlers({
  closeState,
  countOf,
}: CloseFactsOptions): Pick<BridgeHandlers, "sessions.closing"> {
  return {
    "sessions.closing": async ({ id }, owner) => {
      if (closeState(id, owner) === undefined) return nothingStops;
      const processes = await boundedCount(() => countOf(id));
      const state = closeState(id, owner);
      return state === undefined ? nothingStops : { ...state, processes };
    },
  };
}
