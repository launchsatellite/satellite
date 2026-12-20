import type { CloudAct, CloudCopyView } from "../../shared/bridge-contract.ts";
import { ageReadout } from "../processes/process-words.ts";

const steps: Record<NonNullable<CloudCopyView["step"]>, string> = {
  start: "Starting",
  github: "Sign in",
  clone: "Cloning",
  setup: "Setting up",
  ready: "On",
  failed: "Off",
};
const states = {
  waking: "Waking",
  stopping: "Stopping",
  asleep: "Asleep",
  failed: "Off",
  removing: "Removing",
};

export function isOpen({ state, step }: CloudCopyView): boolean {
  return state === "on" && step === "ready";
}

export function copyReadout(copy: CloudCopyView, now: number): string {
  if (copy.state === "making") return copy.step === null ? "Starting" : steps[copy.step];
  if (copy.state !== "on") return states[copy.state];
  return copy.since === 0 ? "On" : `On ${ageReadout(Math.max(0, now - copy.since))}`;
}

export function waitingWords(copy: CloudCopyView): { text: string; act: "wake" | "page" | null } {
  switch (copy.state) {
    case "asleep":
      return { text: "Asleep, with every file kept.", act: "wake" };
    case "waking":
      return { text: "Waking. This takes a few seconds.", act: null };
    case "stopping":
      return { text: "Stopping, and keeping every file.", act: null };
    case "removing":
      return { text: "Removing this copy and its files.", act: null };
    case "failed":
      return copy.step === null
        ? { text: "This copy couldn't start.", act: "wake" }
        : { text: "This copy couldn't clone its repository.", act: "page" };
    case "making":
      return copy.step === "github"
        ? { text: "This copy waits for your GitHub sign-in.", act: "page" }
        : { text: "This copy is being made.", act: "page" };
    case "on":
      return { text: "Reading what runs in this copy.", act: null };
  }
}

export interface CopyAct {
  readonly act: CloudAct;
  readonly name: string;
  readonly asks: boolean;
}

export function copyActs({ state, step, working }: CloudCopyView): CopyAct[] {
  const isMoving = state === "waking" || state === "stopping" || state === "removing";
  if (isMoving || ((state === "making" || state === "failed") && step === "start")) return [];
  const isDown = state === "asleep" || (state === "failed" && step === null);
  return [
    ...(state === "failed" && step === "failed"
      ? [{ act: "retry", name: "Try again", asks: false } as const]
      : []),
    ...(isDown
      ? [{ act: "wake", name: "Wake", asks: false } as const]
      : [{ act: "stop", name: "Stop", asks: working } as const]),
    ...(state === "on" ? [{ act: "restart", name: "Restart", asks: working } as const] : []),
    { act: "remove", name: "Remove…", asks: true },
  ];
}
