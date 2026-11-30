import type { MessageBoxOptions } from "electron";

export interface QuitFacts {
  sessions: number;
  midTask: number;
  unseen: number;
  lost: number;
  processes: number | null;
}

export const quitButton = 0;

function counted(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

function listed(parts: readonly string[]): string {
  return parts.length < 2
    ? parts.join("")
    : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1) ?? ""}`;
}

export function asksToQuit({ sessions, midTask, unseen, lost, processes }: QuitFacts): boolean {
  if (sessions === 0) return false;
  return midTask > 0 || unseen > 0 || lost > 0 || processes !== 0;
}

export function quitQuestion({ midTask, unseen, lost, processes }: QuitFacts): MessageBoxOptions {
  const parts = [
    ...(midTask > 0 ? [counted(midTask, "session mid-task", "sessions mid-task")] : []),
    ...(unseen > 0
      ? [
          counted(
            unseen,
            "session or terminal whose status Satellite can't see",
            "sessions or terminals whose status Satellite can't see",
          ),
        ]
      : []),
    ...(processes === null
      ? ["anything still running, which Satellite couldn't check in time"]
      : processes > 0
        ? [counted(processes, "running process", "running processes")]
        : []),
  ];
  const sentences = [
    ...(parts.length > 0 ? [`Quitting stops ${listed(parts)}.`] : []),
    ...(lost > 0
      ? [
          `Quitting doesn't stop ${counted(lost, "lost session or terminal", "lost sessions or terminals")}, which may still be running.`,
        ]
      : []),
  ];
  return {
    type: "warning",
    message: sentences.join(" "),
    detail:
      "Claude Code picks up a workspace's conversation when you next open it, once Satellite knows its last session ended. Codex sessions stay in Codex's own list. Custom agents and terminals don't come back by themselves.",
    buttons: ["Quit Satellite", "Cancel"],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  };
}
