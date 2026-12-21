import { CloudRefusal, CloudTrouble } from "../../cloud/cloud-client.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import { AbandonedRun, ToolStopped } from "../platform/tools.ts";

export const problemChars = 300;

export function ranOut(error: unknown): boolean {
  return error instanceof ToolStopped || error instanceof AbandonedRun;
}

export function cloudProblem(error: unknown): string {
  if (ranOut(error)) return "Vercel didn't answer in time.";
  if (
    error instanceof CloudRefusal ||
    error instanceof CloudTrouble ||
    error instanceof BridgeFailure
  ) {
    const sentence = visibleText(error.message);
    const theirs = error instanceof CloudRefusal && error.status > 0 && error.status !== 401;
    const whole = theirs ? `Vercel refused that. It answered ${sentence}` : sentence;
    if (sentence !== "") return whole.slice(0, problemChars);
  }
  console.error("Satellite could not use Vercel", error);
  return "Satellite couldn't finish that with Vercel. Try again.";
}
