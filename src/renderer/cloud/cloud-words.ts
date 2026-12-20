import type { CloudAct, CloudCopyView, CloudView } from "../../shared/bridge-contract.ts";
import {
  addedHosts,
  cloudHost,
  isListedHost,
  fitsVariables,
  isRefusedVariable,
  variableName,
  variablesLimit,
  type CopyVariable,
} from "../../shared/cloud-choices.ts";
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

export const stateNames: Record<CloudCopyView["state"], string> = {
  making: "Being made",
  on: "On",
  waking: "Waking",
  stopping: "Stopping",
  asleep: "Asleep",
  failed: "Couldn't start",
  removing: "Removing",
};
export const quietTimes = ["15m", "30m", "2h"] as const;
export const quietNames = { "15m": "15 minutes", "30m": "30 minutes", "2h": "2 hours" } as const;
const minuteMs = 60_000;
const soonMs = 5 * minuteMs;

export function isPro(cloud: CloudView | null | undefined): boolean {
  const plan = cloud?.account.state === "connected" ? cloud.account.team?.plan : undefined;
  return plan === "pro" || plan === "enterprise";
}

export function variableProblem(draft: CopyVariable, all: readonly CopyVariable[]): string | null {
  const { name } = draft;
  if (!variableName.safeParse(name).success) {
    return "A name starts with a letter or _ and holds only letters, digits and _.";
  }
  if (isRefusedVariable(name)) return `The copy needs its own ${name}, so it can't be set here.`;
  const others = all.filter((one) => one.name !== name);
  if (others.length >= variablesLimit) {
    return `A copy holds at most ${String(variablesLimit)} variables. Remove one first.`;
  }
  return fitsVariables([...others, draft])
    ? null
    : "Together these variables are too much for a copy. Shorten a value or remove one first.";
}

export function hostProblem(host: string, hosts: readonly string[]): string | null {
  if (!cloudHost.safeParse(host).success) {
    return "Type a host such as docs.acme.dev, without https or a path.";
  }
  if (isListedHost(host) || hosts.includes(host)) return "The copy already reaches that host.";
  return addedHosts.safeParse([...hosts, host]).success
    ? null
    : "A copy holds at most 50 added hosts. Remove one first.";
}

export function isOpen({ state, step }: CloudCopyView): boolean {
  return state === "on" && step === "ready";
}

export function copyReadout(
  copy: Pick<CloudCopyView, "state" | "step" | "since" | "sleepsAt">,
  now: number,
): string {
  if (copy.state === "making") return copy.step === null ? "Starting" : steps[copy.step];
  if (copy.state !== "on") return states[copy.state];
  const left = copy.sleepsAt === null ? Infinity : copy.sleepsAt - now;
  if (left <= 0) return "Sleeps soon";
  if (left <= soonMs) return `Sleeps in ${String(Math.ceil(left / minuteMs))}M`;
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
    ...(state === "on" || state === "asleep"
      ? [{ act: "resize", name: "Change size…", asks: true } as const]
      : []),
    { act: "remove", name: "Remove…", asks: true },
  ];
}
