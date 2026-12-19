import { CloudRefusal } from "../../cloud/cloud-client.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { BridgeFailure } from "../bridge/registry.ts";
import { AbandonedRun, ToolStopped } from "../platform/tools.ts";

const problemChars = 300;

export function ranOut(error: unknown): boolean {
  return error instanceof ToolStopped || error instanceof AbandonedRun;
}

export function cloudProblem(error: unknown): string {
  if (ranOut(error)) return "Vercel didn't answer in time.";
  if (error instanceof CloudRefusal || error instanceof BridgeFailure) {
    const sentence = visibleText(error.message).slice(0, problemChars);
    if (sentence !== "") return sentence;
  }
  console.error("Satellite could not use Vercel", error);
  return "Satellite couldn't finish that with Vercel. Try again.";
}
