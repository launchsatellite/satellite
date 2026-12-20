import { createContext, useContext } from "react";
import { agentChoices, type AgentChoice } from "./agent-choices.ts";

const AgentsContext = createContext<readonly AgentChoice[]>(agentChoices([]));

const OfferedContext = createContext<readonly AgentChoice[] | null>(null);

export const AgentsProvider = AgentsContext.Provider;
export const OfferedAgentsProvider = OfferedContext.Provider;

export function useAgentChoices(): readonly AgentChoice[] {
  return useContext(AgentsContext);
}

export function useOfferedAgents(): readonly AgentChoice[] {
  const every = useContext(AgentsContext);
  return useContext(OfferedContext) ?? every;
}
