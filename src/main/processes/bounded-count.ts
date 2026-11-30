import { setTimeout as delay } from "node:timers/promises";

export const countWaitMs = 2000;

export function boundedCount(count: () => Promise<number | null>): Promise<number | null> {
  return Promise.race([count().catch(() => null), delay(countWaitMs, null, { ref: false })]);
}
