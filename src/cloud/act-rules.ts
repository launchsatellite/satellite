import type { CloudAct, CloudTeam } from "../shared/bridge-contract.ts";
import type { CopyState } from "./cloud-copy.ts";

export type CopyAct = Exclude<CloudAct, "retry"> | "tune" | "setup" | "variables";

export const movedOn = "That copy changed meanwhile. Try again.";
export const sizeMoved = "Its size changed meanwhile. Look again.";
export const unpushedMoved = "Its unpushed work changed meanwhile. Look again.";
export const needsPro = "That size or quiet time needs Vercel's Pro plan.";

export function isFree(plan: CloudTeam["plan"]): boolean {
  return plan !== "pro" && plan !== "enterprise";
}

export function fitsAct(act: CopyAct, state: CopyState): boolean {
  if (act === "stop" || act === "restart" || act === "setup" || act === "variables") {
    return state === "on";
  }
  if (act === "resize" || act === "tune") return state === "on" || state === "asleep";
  return act === "remove" || state === "asleep" || state === "failed";
}

export interface CopyRun {
  readonly madeAt: number;
  readonly since: number;
}

export function isOtherRun(
  { madeAt, changedAt }: { readonly madeAt: number; readonly changedAt: number },
  run: CopyRun | undefined,
): boolean {
  return run !== undefined && (madeAt !== run.madeAt || changedAt !== run.since);
}
