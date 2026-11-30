import type { SessionEnding, TurnFailure } from "../../shared/bridge-contract.ts";
import { agentNames } from "../../shared/agent-names.ts";
import type { SessionTab } from "./use-sessions.ts";

const failures: Record<TurnFailure, string> = {
  limit: "hit a usage limit",
  "sign-in": "couldn't sign in",
  account: "stopped on an account or billing problem",
  server: "stopped on a server error",
  error: "stopped on an error",
};
const endings: Partial<Record<SessionEnding, string>> = {
  unexpected: "stopped unexpectedly",
  "resume-failed": "couldn't resume its session",
};

function reasonOf({ status, failure, ending }: Pick<SessionTab, "status" | "failure" | "ending">) {
  if (status === "stopped") return ending === null ? undefined : endings[ending];
  return failure === null ? undefined : failures[failure];
}

export function stopSentence(tab: Pick<SessionTab, "program" | "status" | "failure" | "ending">) {
  const reason = reasonOf(tab);
  const name = tab.program === "shell" ? "The terminal" : agentNames[tab.program];
  return reason === undefined ? undefined : `${name} ${reason}.`;
}

export function stopState(tab: Pick<SessionTab, "status" | "failure" | "ending">) {
  const reason = reasonOf(tab);
  return reason === undefined ? undefined : reason.charAt(0).toUpperCase() + reason.slice(1);
}
