import type { BridgeResponse } from "../../shared/bridge-contract.ts";

export type CloseFacts = BridgeResponse<"sessions.closing">;

export const unknownFacts: CloseFacts = { midTask: false, unseen: true, processes: null };

const leads = {
  midTask: "Claude Code is mid-task. ",
  unseen: "Satellite can't see whether Claude Code is mid-task. ",
};

function stopped({ midTask, unseen, processes }: CloseFacts): string {
  const claude = midTask || unseen ? "it" : "Claude Code";
  if (processes === null) {
    return `${claude} and anything it started, which Satellite couldn't check`;
  }
  if (processes === 0) return claude;
  return `${claude} and ${String(processes)} ${processes === 1 ? "process" : "processes"} it started`;
}

export function asksToClose({ midTask, unseen, processes }: CloseFacts): boolean {
  return midTask || unseen || processes !== 0;
}

export function closeSentence(facts: CloseFacts): string {
  const lead = facts.midTask ? leads.midTask : facts.unseen ? leads.unseen : "";
  return `${lead}Closing stops ${stopped(facts)}.`;
}
