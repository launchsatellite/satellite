import { createContext, useContext } from "react";
import { agentChoices, type AgentChoice } from "./agent-choices.ts";

const AgentsContext = createContext<readonly AgentChoice[]>(agentChoices([]));

export const AgentsProvider = AgentsContext.Provider;

export function useAgentChoices(): readonly AgentChoice[] {
  return useContext(AgentsContext);
}
