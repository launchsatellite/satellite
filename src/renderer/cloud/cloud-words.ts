import type { CloudAct, CloudCopyView, CloudView } from "../../shared/bridge-contract.ts";
import {
  addedHosts,
  cloudHost,
  isListedHost,
  fitsVariables,
  hasFilesGone,
  isRefusedVariable,
  setupChars,
  variableChars,
  variableName,
  variablesLimit,
  type CopyVariable,
} from "../../shared/cloud-choices.ts";
import { visibleText } from "../../shared/visible-text.ts";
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
export const planNames = { hobby: "Hobby", pro: "Pro", enterprise: "Enterprise" } as const;
export const planLimits = {
  hobby:
    "Each session stops after 45 minutes and wakes with every file when you open it. Pro runs up to 24 hours. Vercel keeps Hobby for personal projects.",
  pro: "A session runs up to 24 hours, then wakes with every file when you open it.",
  enterprise: "A session runs up to 24 hours, then wakes with every file when you open it.",
} as const;
const minuteMs = 60_000;
const soonMs = 5 * minuteMs;
const dayMs = 24 * 60 * minuteMs;
const warnedMs = 7 * dayMs;

export function isPro(cloud: CloudView | null | undefined): boolean {
  const plan = cloud?.account.state === "connected" ? cloud.account.team?.plan : undefined;
  return plan === "pro" || plan === "enterprise";
}

export function variableProblem(draft: CopyVariable, all: readonly CopyVariable[]): string | null {
  const { name, value } = draft;
  if (!variableName.safeParse(name).success) {
    return "A name starts with a letter or _ and holds only letters, digits and _.";
  }
  if (isRefusedVariable(name)) return `The copy needs its own ${name}, so it can't be set here.`;
  if (value.length > variableChars) {
    return `This value has ${String(value.length)} characters and a value holds up to ${String(variableChars)}. Shorten it.`;
  }
  const others = all.filter((one) => one.name !== name);
  if (others.length >= variablesLimit) {
    return `A copy holds at most ${String(variablesLimit)} variables. Remove one first.`;
  }
  return fitsVariables([...others, draft])
    ? null
    : "Together these variables are too much for a copy. Shorten a value or remove one first.";
}

export function setupProblem(command: string): string | null {
  return command.length > setupChars
    ? `This command has ${String(command.length)} characters and a setup command holds up to ${String(setupChars)}. Shorten it.`
    : null;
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

export function unpushedSentence(unpushed: string): string {
  if (unpushed === "") return "Everything it committed is pushed.";
  const parts = unpushed.split(" ");
  const rest = parts.find((part) => part.startsWith("~"))?.slice(1);
  const names = parts.filter((part) => part !== "?" && !part.startsWith("~")).map(visibleText);
  const more =
    rest === undefined
      ? []
      : [names.length === 0 ? `${rest} ${rest === "1" ? "place" : "places"}` : `${rest} more`];
  const places = [...(names.length === 0 ? [] : [names.join(", ")]), ...more].join(" and ");
  const named = `It holds work that isn't pushed, in ${places}.`;
  if (parts.includes("?")) {
    return places === ""
      ? "Satellite can't tell whether it holds work that isn't pushed."
      : `${named} That's from its last check, so it can hold more.`;
  }
  return places === "" ? "It holds work that isn't pushed." : named;
}

export function leftSentence({
  repository,
  unpushed,
}: Pick<CloudCopyView, "repository" | "unpushed">): string {
  return repository === null
    ? "Nothing in it is saved anywhere else. Every file its agents wrote goes with it."
    : unpushedSentence(unpushed);
}

const goneWords =
  "Vercel deleted this copy's files and sign-ins. Remove it, then add a new one when you need it.";

function daysLeft({ state, deletedAt }: Pick<CloudCopyView, "state" | "deletedAt">, now: number) {
  const left = state !== "asleep" || deletedAt === null ? Infinity : deletedAt - now;
  return left > warnedMs ? null : Math.max(0, Math.ceil(left / dayMs));
}

export function isDeleted(copy: Pick<CloudCopyView, "state" | "deletedAt">): boolean {
  return (copy.state === "asleep" || copy.state === "failed") && hasFilesGone(copy);
}

export function deletionSentence(
  copy: Pick<CloudCopyView, "state" | "deletedAt" | "repository" | "unpushed">,
  now: number,
): string | null {
  if (isDeleted(copy)) return goneWords;
  const days = daysLeft(copy, now);
  if (days === null) return null;
  const unpushed = leftSentence(copy);
  if (days === 0) {
    return `Nobody used this copy for 30 days, so Vercel may have deleted its files and sign-ins. ${unpushed} Waking it starts the 30 days again if they're still there.`;
  }
  const when = days === 1 ? "within a day" : `in ${String(days)} days`;
  return `Vercel deletes this copy ${when}, with its files and sign-ins, since nobody used it. ${unpushed} Waking it starts the 30 days again.`;
}

export function isOpen({ state, step }: CloudCopyView): boolean {
  return state === "on" && step === "ready";
}

export function copyReadout(
  copy: Pick<CloudCopyView, "state" | "step" | "since" | "sleepsAt" | "deletedAt">,
  now: number,
): string {
  if (copy.state === "making") return copy.step === null ? "Starting" : steps[copy.step];
  if (isDeleted(copy)) return "Deleted";
  const days = daysLeft(copy, now);
  if (days !== null) return days === 0 ? "Deleted soon" : `Deleted in ${String(days)}D`;
  if (copy.state !== "on") return states[copy.state];
  const left = copy.sleepsAt === null ? Infinity : copy.sleepsAt - now;
  if (left <= 0) return "Sleeps soon";
  if (left <= soonMs) return `Sleeps in ${String(Math.ceil(left / minuteMs))}M`;
  return copy.since === 0 ? "On" : `On ${ageReadout(Math.max(0, now - copy.since))}`;
}

export function showsSteps({ state, step }: CloudCopyView): boolean {
  return state === "making" || (state === "failed" && step !== null);
}

export function waitingWords(
  copy: CloudCopyView,
  now: number,
): { text: string; act: "wake" | "page" | "remove" | null } {
  switch (copy.state) {
    case "asleep":
      return {
        text: deletionSentence(copy, now) ?? "Asleep, with every file kept.",
        act: isDeleted(copy) ? "remove" : "wake",
      };
    case "waking":
      return { text: "Waking. This takes a few seconds.", act: null };
    case "stopping":
      return { text: "Stopping, and keeping every file.", act: null };
    case "removing":
      return { text: "Removing this copy and its files.", act: null };
    case "failed":
      if (isDeleted(copy)) return { text: goneWords, act: "remove" };
      if (copy.repository === null && copy.step === "ready") {
        return { text: "This copy couldn't start.", act: "wake" };
      }
      if (copy.repository === null && copy.step !== null) {
        const act = copy.step === "start" ? "page" : "remove";
        return { text: "The Deck's cloud copy couldn't be made.", act };
      }
      return copy.step === null
        ? { text: "This copy couldn't start.", act: "wake" }
        : { text: "This copy couldn't clone its repository.", act: "page" };
    case "making":
      if (copy.repository === null) {
        return { text: "The Deck's cloud copy is being made.", act: null };
      }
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

export function copyActs(copy: CloudCopyView): CopyAct[] {
  const { repository, state, step, working } = copy;
  const remove = { act: "remove", name: "Remove…", asks: true } as const;
  if (isDeleted(copy)) return [remove];
  const isMoving = state === "waking" || state === "stopping" || state === "removing";
  if (isMoving || ((state === "making" || state === "failed") && step === "start")) return [];
  const isDown = state === "asleep" || (state === "failed" && step === null);
  return [
    ...(repository !== null && state === "failed" && step === "failed"
      ? [{ act: "retry", name: "Try again", asks: false } as const]
      : []),
    ...(isDown
      ? [{ act: "wake", name: "Wake", asks: false } as const]
      : [{ act: "stop", name: "Stop", asks: working } as const]),
    ...(state === "on" ? [{ act: "restart", name: "Restart", asks: working } as const] : []),
    ...(state === "on" || state === "asleep"
      ? [{ act: "resize", name: "Change size…", asks: true } as const]
      : []),
    remove,
  ];
}
