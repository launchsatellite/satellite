import type { InboxReason, SessionReason } from "../inbox/inbox.ts";

export interface CardTurn {
  reason: SessionReason;
  more: number;
}

export function cardTurn(
  reasons: readonly InboxReason[],
  onScreen: ReadonlySet<string>,
): CardTurn | undefined {
  const waiting = reasons
    .filter(
      (reason): reason is SessionReason => reason.kind === "session" && !onScreen.has(reason.tab),
    )
    .toSorted((one, other) => one.since - other.since || one.tab.localeCompare(other.tab));
  const [first] = waiting;
  return first === undefined ? undefined : { reason: first, more: waiting.length - 1 };
}
