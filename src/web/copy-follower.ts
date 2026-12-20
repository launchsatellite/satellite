import type { WebCopy } from "../cloud/web-calls.ts";
import type { WebProblem, WebReply } from "./web-api-client.ts";

export interface Followed {
  readonly copies: readonly WebCopy[] | null;
  readonly problem: WebProblem | null;
  readonly canAsk: boolean;
}
export type CopyFollower = ReturnType<typeof createCopyFollower>;

const listEveryMs = 60_000;
const firstRetryMs = 2000;
const hiddenMs = 30_000;
const pressEveryMs = 60_000;

export function waitAfter(
  problem: WebProblem | null,
  failures: number,
  roll: number,
): number | null {
  switch (problem?.kind) {
    case undefined:
      return listEveryMs;
    case "login":
    case "closed":
      return null;
    case "limit":
    case "refused":
    case "failed": {
      const longest = Math.min(firstRetryMs * 2 ** (failures - 1), listEveryMs);
      const wait = (longest * (1 + roll)) / 2;
      return problem.kind === "limit" ? Math.max(problem.waitMs, wait) : wait;
    }
  }
}

export function createCopyFollower(
  list: (signal: AbortSignal) => Promise<WebReply<readonly WebCopy[]>>,
) {
  const listeners = new Set<() => void>();
  let followed: Followed = { copies: null, problem: null, canAsk: true };
  let asking: AbortController | undefined;
  let next: ReturnType<typeof setTimeout> | undefined;
  let hiding: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  let heldUntil = 0;

  const show = (changed: Partial<Followed>) => {
    followed = { ...followed, ...changed };
    for (const listener of listeners) listener();
  };

  const ask = async (): Promise<void> => {
    if (asking !== undefined) return;
    clearTimeout(next);
    const mine = new AbortController();
    asking = mine;
    const reply = await list(mine.signal);
    if (asking !== mine) return;
    asking = undefined;
    failures = reply.ok ? 0 : failures + 1;
    const problem = reply.ok ? null : reply.problem;
    const wait = waitAfter(problem, failures, Math.random());
    heldUntil = problem === null ? 0 : Date.now() + (wait ?? 0);
    if (wait !== null) askIn(wait);
    show(reply.ok ? { copies: reply.value, problem } : { problem });
  };

  const askIn = (ms: number) => {
    clearTimeout(next);
    next = setTimeout(() => void ask(), ms);
  };

  return {
    read: (): Followed => followed,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    again: () => {
      if (!followed.canAsk) return;
      show({ canAsk: false });
      setTimeout(() => {
        show({ canAsk: true });
      }, pressEveryMs);
      void ask();
    },
    seen: (visible: boolean) => {
      clearTimeout(hiding);
      if (!visible) {
        hiding = setTimeout(() => {
          clearTimeout(next);
          asking?.abort();
          asking = undefined;
        }, hiddenMs);
      } else if (followed.problem?.kind !== "closed") {
        askIn(Math.max(0, heldUntil - Date.now()));
      }
    },
  };
}
