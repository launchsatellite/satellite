import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WebCopy } from "../cloud/web-calls.ts";
import { createCopyFollower, waitAfter } from "./copy-follower.ts";
import type { WebProblem, WebReply } from "./web-api-client.ts";

const none: WebReply<readonly WebCopy[]> = { ok: true, value: [] };
const no = (problem: WebProblem) => ({ ok: false, problem }) as const;
const failed = { kind: "failed", message: "Down." } as const;

function followed(first: WebReply<readonly WebCopy[]> = none) {
  const world = { reply: first };
  const list = vi.fn(() => Promise.resolve(world.reply));
  const follower = createCopyFollower(list);
  follower.seen(true);
  return { world, list, follower };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("waitAfter", () => {
  it("doubles from two seconds to a minute, spread over half of each wait", () => {
    expect([1, 2, 3, 5, 6, 50].map((failures) => waitAfter(failed, failures, 1))).toEqual([
      2000, 4000, 8000, 32_000, 60_000, 60_000,
    ]);
    expect(waitAfter(failed, 3, 0)).toBe(4000);
  });

  it("backs off from a pause of no length and keeps a longer one", () => {
    const limit = (waitMs: number) => ({ kind: "limit", waitMs }) as const;
    expect(waitAfter(limit(1000), 5, 1)).toBe(32_000);
    expect(waitAfter(limit(120_000), 5, 1)).toBe(120_000);
  });
});

describe("createCopyFollower", () => {
  it("asks once a minute while shown and nothing once hidden for 30 seconds", async () => {
    const { list, follower } = followed();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(list).toHaveBeenCalledTimes(2);
    follower.seen(false);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(list).toHaveBeenCalledTimes(2);
    follower.seen(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(list).toHaveBeenCalledTimes(3);
  });

  it("drops a request the hidden page cut short and asks anew when shown", async () => {
    const answers: ((reply: WebReply<readonly WebCopy[]>) => void)[] = [];
    const signals: AbortSignal[] = [];
    const follower = createCopyFollower((signal) => {
      signals.push(signal);
      return new Promise((resolve) => answers.push(resolve));
    });
    follower.seen(true);
    await vi.advanceTimersByTimeAsync(0);
    follower.seen(false);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(signals[0]?.aborted).toBe(true);
    answers[0]?.(no(failed));
    follower.seen(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(follower.read().problem).toBeNull();
    expect(answers).toHaveLength(2);
  });

  it("asks nobody after the login ended until the page is shown again", async () => {
    const { list, follower } = followed(no({ kind: "login" }));
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(list).toHaveBeenCalledTimes(1);
    follower.seen(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("asks a closed web app only on a press, at most once a minute", async () => {
    const { world, list, follower } = followed(no({ kind: "closed", message: "Off." }));
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    follower.seen(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(list).toHaveBeenCalledTimes(1);
    follower.again();
    follower.again();
    await vi.advanceTimersByTimeAsync(59_000);
    follower.again();
    expect(list).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1000);
    world.reply = none;
    follower.again();
    await vi.advanceTimersByTimeAsync(0);
    expect(list).toHaveBeenCalledTimes(3);
    expect(follower.read()).toMatchObject({ copies: [], problem: null });
  });

  it("keeps Vercel's pause when the page is hidden and shown again", async () => {
    const { list, follower } = followed(no({ kind: "limit", waitMs: 120_000 }));
    await vi.advanceTimersByTimeAsync(10_000);
    follower.seen(false);
    await vi.advanceTimersByTimeAsync(40_000);
    follower.seen(true);
    await vi.advanceTimersByTimeAsync(69_000);
    expect(list).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("waits out a backoff however often the page is shown again", async () => {
    vi.spyOn(Math, "random").mockReturnValue(1);
    const { list, follower } = followed(no(failed));
    await vi.advanceTimersByTimeAsync(2000);
    expect(list).toHaveBeenCalledTimes(2);
    for (let times = 0; times < 5; times += 1) {
      follower.seen(false);
      follower.seen(true);
      await vi.advanceTimersByTimeAsync(700);
    }
    expect(list).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(500);
    expect(list).toHaveBeenCalledTimes(3);
  });

  it("keeps the last list on screen while it can't be read", async () => {
    const { world, follower } = followed();
    await vi.advanceTimersByTimeAsync(0);
    world.reply = no(failed);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(follower.read()).toMatchObject({ copies: [], problem: failed });
  });
});
