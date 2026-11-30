import type { BridgeResponse } from "../../shared/bridge-contract.ts";
import { agentNames } from "../../shared/agent-names.ts";
import { type Program } from "./session-names.ts";

export type CloseFacts = BridgeResponse<"sessions.closing">;

export const unknownFacts: CloseFacts = { midTask: false, unseen: true, processes: null };

function stopped({ processes }: CloseFacts, name: string): string {
  if (processes === null) {
    return `${name} and anything it started, which Satellite couldn't check`;
  }
  if (processes === 0) return name;
  return `${name} and ${String(processes)} ${processes === 1 ? "process" : "processes"} it started`;
}

export function asksToClose({ midTask, unseen, processes }: CloseFacts): boolean {
  return midTask || unseen || processes !== 0;
}

export function closeSentence(facts: CloseFacts, program: Program): string {
  if (program === "shell") return `Closing stops ${stopped(facts, "the terminal")}.`;
  const name = agentNames[program];
  const lead = facts.midTask
    ? `${name} is mid-task. `
    : facts.unseen
      ? `Satellite can't see whether ${name} is mid-task. `
      : "";
  return `${lead}Closing stops ${stopped(facts, lead === "" ? name : "it")}.`;
}
