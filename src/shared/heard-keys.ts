import type { SessionStatus } from "./bridge-contract.ts";

const escape = "\u001b";
const ctrlC = "\u0003";
const shiftTab = "\u001b[Z";
const answerKeys = new Set(["\r", shiftTab, "0", "1", "2", "3", "4", "5", "6", "7", "8", "9"]);

export function answersQuestion(data: string): boolean {
  return answerKeys.has(data);
}

export function declinesQuestion(data: string): boolean {
  return data === escape;
}

export function interruptsTurn(data: string): boolean {
  return data === escape || data === ctrlC;
}

export function keyHeard(
  status: SessionStatus | undefined,
  data: string,
): "AnswerKey" | "DeclineKey" | "Interrupted" | undefined {
  if (status === "working" && interruptsTurn(data)) return "Interrupted";
  if (status !== "needs-you") return undefined;
  if (declinesQuestion(data)) return "DeclineKey";
  return answersQuestion(data) ? "AnswerKey" : undefined;
}
