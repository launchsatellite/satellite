import type { CloudTeam } from "../shared/bridge-contract.ts";
import type { CopyState } from "./cloud-copy.ts";

export type CopyAct = "stop" | "restart" | "resize" | "wake" | "remove";

export const movedOn = "That copy changed meanwhile. Try again.";
export const sizeMoved = "Its size changed meanwhile. Look again.";
export const unpushedMoved = "Its unpushed work changed meanwhile. Look again.";
export const needsPro = "That size or quiet time needs Vercel's Pro plan.";

export function isFree(plan: CloudTeam["plan"]): boolean {
  return plan !== "pro" && plan !== "enterprise";
}

export function fitsAct(act: CopyAct, state: CopyState): boolean {
  if (act === "stop" || act === "restart") return state === "on";
  if (act === "resize") return state === "on" || state === "asleep";
  return act === "remove" || state === "asleep" || state === "failed";
}
