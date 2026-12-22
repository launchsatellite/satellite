import type { UsageLimit, UsageLimits } from "../../shared/bridge-contract.ts";

export const nearlyFull = 90;

export function resetWords(resets: number, now: number): string {
  const at = new Date(resets);
  const time = at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (at.toDateString() === new Date(now).toDateString()) return time;
  return `${at.toLocaleDateString("en", { weekday: "short" })} ${time}`;
}

export function currentLimits(limits: UsageLimits | null, now: number): UsageLimits | null {
  if (limits === null) return null;
  const current = (limit: UsageLimit | null) =>
    limit === null || (limit.resets !== null && limit.resets <= now) ? null : limit;
  const hours = current(limits.hours);
  const week = current(limits.week);
  return hours === null && week === null ? null : { hours, week };
}

export function limitsSentence(limits: UsageLimits, now: number): string {
  const words = (name: string, limit: UsageLimit | null) => {
    if (limit === null) return [];
    const resets = limit.resets === null ? "" : `, resets ${resetWords(limit.resets, now)}`;
    return [`${name} ${String(limit.used)}% used${resets}.`];
  };
  return [...words("5 hours", limits.hours), ...words("Week", limits.week)].join(" ");
}
