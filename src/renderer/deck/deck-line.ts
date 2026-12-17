import type { ShownStatus } from "../sessions/session-pixel.ts";

export const deckInvite = "Ask anything, try an idea";

const busiest: readonly ShownStatus[] = ["working", "done", "running", "idle", "stopped"];

export function plateLine(
  tabs: readonly { name: string; status: ShownStatus }[],
  empty: string = deckInvite,
): {
  text: string;
  needs: boolean;
} {
  const waiting = tabs.find((tab) => tab.status === "needs-you");
  if (waiting !== undefined) return { text: `${waiting.name} needs you`, needs: true };
  for (const status of busiest) {
    const tab = tabs.find((each) => each.status === status);
    if (tab !== undefined) return { text: tab.name, needs: false };
  }
  return { text: empty, needs: false };
}
