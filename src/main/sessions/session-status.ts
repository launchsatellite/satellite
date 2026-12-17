import { z } from "zod";
import type { SessionStatus, TurnFailure } from "../../shared/bridge-contract.ts";
import type { HookEventName } from "./claude-launch.ts";

export type Agent = string | null;
export interface ToolPlace {
  readonly path: string;
  readonly named: boolean;
}
export interface SessionState {
  readonly status: SessionStatus;
  readonly askers: readonly Agent[];
  readonly failure?: TurnFailure;
}
export type SessionEvent =
  | { name: "Notification"; type: string | null; agent: Agent }
  | { name: "PermissionRequest" | SubagentEventName; agent: Agent }
  | { name: ToolEventName; agent: Agent; place?: ToolPlace }
  | { name: "StopFailure"; failure: TurnFailure }
  | {
      name: Exclude<
        HookEventName,
        "Notification" | "PermissionRequest" | ToolEventName | SubagentEventName | "StopFailure"
      >;
    }
  | { name: "Exit" }
  | { name: "AnswerKey" }
  | { name: "DeclineKey" }
  | { name: "Interrupted" }
  | { name: "Reported"; status: Exclude<SessionStatus, "stopped"> };
type ToolEventName = "PostToolUse" | "PostToolUseFailure";
type SubagentEventName = "SubagentStart" | "SubagentStop";

export const mainThread = "";

const askerLimit = 16;
const asks = new Set([
  "permission_prompt",
  "elicitation_dialog",
  "elicitation_url_dialog",
  "agent_needs_input",
  "quota_auto_resume_stale",
]);
const stopErrors = z.enum([
  "rate_limit",
  "authentication_failed",
  "oauth_org_not_allowed",
  "account_on_hold",
  "billing_error",
  "invalid_request",
  "model_not_found",
  "server_error",
  "max_output_tokens",
  "cloud_credential_error",
  "unknown",
]);
const failures: Record<z.output<typeof stopErrors>, TurnFailure> = {
  rate_limit: "limit",
  authentication_failed: "sign-in",
  cloud_credential_error: "sign-in",
  oauth_org_not_allowed: "account",
  account_on_hold: "account",
  billing_error: "account",
  server_error: "server",
  invalid_request: "error",
  model_not_found: "error",
  max_output_tokens: "error",
  unknown: "error",
};
const answers = new Set(["elicitation_complete", "elicitation_response"]);
const escape = "\u001b";
const ctrlC = "\u0003";
const shiftTab = "\u001b[Z";
const answerKeys = new Set(["\r", shiftTab, "0", "1", "2", "3", "4", "5", "6", "7", "8", "9"]);
const clickStart = "\u001b[<0;";
const clickEnd = /^(\d{1,4};\d{1,4})([Mm])$/;

function asking(current: SessionState, agent: Agent): SessionState {
  const askers = current.status === "needs-you" ? current.askers : [];
  return { status: "needs-you", askers: [...askers, agent].slice(-askerLimit) };
}

function afterNotification(current: SessionState, type: string | null, agent: Agent): SessionState {
  const { status } = current;
  if (type !== null && asks.has(type)) {
    return status === "needs-you" ? current : asking(current, agent);
  }
  if (type !== null && answers.has(type)) {
    return status === "needs-you" ? { status: "working", askers: [] } : current;
  }
  if (type === "quota_auto_resume_fired") return { status: "working", askers: [] };
  if (type === "idle_prompt" && (status === "working" || status === "needs-you")) {
    return { status: "done", askers: [] };
  }
  return current;
}

function afterTool(current: SessionState, agent: Agent): SessionState {
  if (current.status !== "needs-you") return { status: "working", askers: [] };
  const known = agent === null ? -1 : current.askers.indexOf(agent);
  const answered = known === -1 ? current.askers.indexOf(null) : known;
  const askers = current.askers.filter((_, index) => index !== answered);
  return askers.length === 0 ? { status: "working", askers } : { ...current, askers };
}

export function failureOf(error: unknown): TurnFailure {
  const known = stopErrors.safeParse(error);
  return known.success ? failures[known.data] : "error";
}

export function answersQuestion(data: string): boolean {
  return answerKeys.has(data);
}

export function primaryClick(data: string): { pressed: boolean; cell: string } | undefined {
  if (!data.startsWith(clickStart)) return undefined;
  const [, cell, end] = clickEnd.exec(data.slice(clickStart.length)) ?? [];
  return cell === undefined ? undefined : { pressed: end === "M", cell };
}

export function declinesQuestion(data: string): boolean {
  return data === escape;
}

export function interruptsTurn(data: string): boolean {
  return data === escape || data === ctrlC;
}

export function nextState(current: SessionState, event: SessionEvent): SessionState {
  if (current.status === "stopped") return current;
  switch (event.name) {
    case "Exit":
      return { status: "stopped", askers: [] };
    case "Reported":
      return { status: event.status, askers: [] };
    case "AnswerKey":
      return current.status === "needs-you" ? { status: "working", askers: [] } : current;
    case "DeclineKey":
      return current.status === "needs-you" ? { status: "idle", askers: [] } : current;
    case "Interrupted":
      return current.status === "working" ? { status: "idle", askers: [] } : current;
    case "Notification":
      return afterNotification(current, event.type, event.agent);
    case "PostToolUse":
    case "PostToolUseFailure":
      return afterTool(current, event.agent);
    case "PermissionRequest":
      return asking(current, event.agent);
    case "SubagentStart":
    case "SubagentStop":
      return current;
    case "UserPromptSubmit":
      return { status: "working", askers: [] };
    case "Stop":
      return { status: "done", askers: [] };
    case "StopFailure":
      return { status: "idle", askers: [], failure: event.failure };
  }
}
