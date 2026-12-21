import type { CloudAct, CloudCopyView } from "../shared/bridge-contract.ts";
import { deckCopyId } from "../shared/deck.ts";
import { minuteMs, type CloudCopy, type CopyRef } from "./cloud-copy.ts";
import type { CopyReport } from "./kit-calls.ts";
import { unpushedIn } from "./unpushed-work.ts";

export type Doing = CloudAct | "keep" | "change";
export interface ViewedCopy {
  readonly copy: Omit<CloudCopy, "installed" | "saved">;
  readonly report: CopyReport | null;
  readonly problem: string | null;
  readonly isNew: boolean;
  readonly quietAt: number | null;
}

export const hobbyLimitMs = 45 * minuteMs;
const proLimitMs = 24 * 60 * minuteMs;
const actStates = {
  stop: "stopping",
  restart: "waking",
  resize: "waking",
  wake: "waking",
  remove: "removing",
  retry: "making",
  keep: "waking",
} as const;

function problemOf(report: CopyReport | null): string | null {
  if (report === null) return null;
  const said = report.problem === "" ? null : report.problem;
  if (report.step === "failed") return said ?? "This copy couldn't clone its repository.";
  if (report.setup === "failed") {
    return "The setup command failed. The copy is ready without what it should have set up.";
  }
  return said;
}

function movingState(
  doing: Doing | undefined,
  state: CloudCopyView["state"],
): CloudCopyView["state"] | undefined {
  if (doing === undefined || doing === "change") return undefined;
  return doing === "resize" && state === "asleep" ? undefined : actStates[doing];
}

function heldIn(report: CopyReport | null): Pick<CloudCopyView, "setup" | "variables" | "github"> {
  if (report === null) return { setup: null, variables: null, github: null };
  const { setup: state, setupCommand: command, variables, github } = report;
  return { setup: command === null ? null : { command, state }, variables, github };
}

function limitsOf({ copy, problem, quietAt: at }: ViewedCopy, free: boolean | null) {
  if (free === null || copy.state !== "on" || copy.changedAt === 0)
    return { sleepsAt: null, stopsAt: null };
  const stopsAt = copy.changedAt + (free ? hobbyLimitMs : proLimitMs);
  const isSure = !free && at !== null && problem === null;
  return { stopsAt, sleepsAt: isSure ? Math.min(at, stopsAt) : stopsAt };
}

export function placeOf({ kind, id }: CopyRef): string {
  return kind === "deck" ? deckCopyId : id;
}

export function shownCopy(
  one: ViewedCopy,
  doing: Doing | undefined,
  free: boolean | null,
): CloudCopyView[] {
  const { copy, report, problem, isNew } = one;
  const { agent, size, quiet, state, keep, network, confined, deletedAt } = copy;
  const id = placeOf(copy);
  const repository = copy.kind === "deck" ? null : copy.repository;
  if (copy.kind !== "deck" && repository === null) return [];
  const step = report?.step ?? (isNew ? "start" : null);
  const making = state === "on" && step !== null && step !== "ready";
  const moving = movingState(doing, state);
  return [
    {
      ...{ id, repository, agent, size, quiet, keep, network, confined, deletedAt },
      madeAt: copy.madeAt,
      ...heldIn(report),
      state: moving ?? (making ? (step === "failed" ? "failed" : "making") : state),
      working: report?.sessions.some(({ status }) => status === "working") ?? false,
      unpushed: unpushedIn(one),
      since: copy.changedAt,
      ...(moving === undefined ? limitsOf(one, free) : { sleepsAt: null, stopsAt: null }),
      workspaces: report?.workspaces ?? [],
      agents: report?.agents ?? [],
      sessions: report?.sessions.filter(({ program }) => program !== "github") ?? [],
      step,
      problem: problem ?? problemOf(report),
    },
  ];
}
