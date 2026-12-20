import { agentNames } from "../../shared/agent-names.ts";
import type { AgentKey, CustomAgent, CustomAgentId } from "../../shared/bridge-contract.ts";
import { customRequestProblem } from "../../shared/custom-request.ts";
import { visibleText } from "../../shared/visible-text.ts";

export interface AgentChoice {
  agent: AgentKey;
  name: string;
  testKey: string;
  takesMessage: boolean;
  listsSessions: boolean;
}

const claude: AgentChoice = {
  agent: "claude",
  name: agentNames.claude,
  testKey: "claude",
  takesMessage: true,
  listsSessions: false,
};
const codex: AgentChoice = {
  agent: "codex",
  name: agentNames.codex,
  testKey: "codex",
  takesMessage: true,
  listsSessions: true,
};

const grok: AgentChoice = {
  agent: "grok",
  name: agentNames.grok,
  testKey: "grok",
  takesMessage: true,
  listsSessions: false,
};

export function isCustomAgent(agent: AgentKey): agent is CustomAgentId {
  return agent.startsWith("custom:");
}

export function agentChoices(custom: readonly CustomAgent[]): AgentChoice[] {
  return [
    claude,
    codex,
    grok,
    ...custom.map(({ id, name, message, resume }, index) => ({
      agent: id,
      name: visibleText(name),
      testKey: `custom-${String(index + 1)}`,
      takesMessage: message !== null,
      listsSessions: resume !== null,
    })),
  ];
}

export function choicesIn(
  choices: readonly AgentChoice[],
  held: readonly AgentKey[] | undefined,
): readonly AgentChoice[] {
  return held === undefined
    ? choices
    : choices.filter(({ agent }) => isCustomAgent(agent) || held.includes(agent));
}

export function agentIn(offered: readonly AgentChoice[], last: AgentChoice): AgentChoice {
  return offered.some(({ agent }) => agent === last.agent) ? last : (offered[0] ?? last);
}

export function choiceOf(choices: readonly AgentChoice[], agent: AgentKey): AgentChoice {
  return choices.find((choice) => choice.agent === agent) ?? claude;
}

export function requestProblem(
  { agent, name, takesMessage }: AgentChoice,
  request: string,
): string | null {
  if (request === "" || !isCustomAgent(agent)) return null;
  return customRequestProblem(name, takesMessage, request) ?? null;
}
