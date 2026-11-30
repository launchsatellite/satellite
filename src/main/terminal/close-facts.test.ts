import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BridgeOwner } from "../bridge/registry.ts";
import { countWaitMs } from "../processes/bounded-count.ts";
import { closeFactsHandlers } from "./close-facts.ts";

const id = "0b8f6a52-5f0e-4f3a-8c5e-1d2b3c4d5e6f";
const page: BridgeOwner = { id: 1, emit: () => undefined, onGone: () => undefined };
const idle = { midTask: false, unseen: false };
const nothing = { midTask: false, unseen: false, processes: 0 };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], fakeNodeBuiltins: true });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("what closing a session stops", () => {
  it("answers a doubt when the count fails or takes longer than its limit", async () => {
    const failing = closeFactsHandlers({
      closeState: () => idle,
      countOf: () => Promise.reject(new Error("unreadable")),
    });
    expect(await failing["sessions.closing"]({ id }, page)).toEqual({ ...idle, processes: null });
    const slow = closeFactsHandlers({
      closeState: () => idle,
      countOf: () => new Promise(() => undefined),
    });
    const answer = slow["sessions.closing"]({ id }, page);
    await vi.advanceTimersByTimeAsync(countWaitMs);
    expect(await answer).toEqual({ ...idle, processes: null });
  });

  it("sees a task that starts, or a session that ends, while it counts", async () => {
    const closeState = vi.fn().mockReturnValueOnce(idle);
    const { "sessions.closing": closing } = closeFactsHandlers({
      closeState,
      countOf: () => Promise.resolve(0),
    });
    closeState.mockReturnValueOnce({ midTask: true, unseen: false });
    expect(await closing({ id }, page)).toEqual({ midTask: true, unseen: false, processes: 0 });
    closeState.mockReturnValueOnce(idle).mockReturnValueOnce(undefined);
    expect(await closing({ id }, page)).toEqual(nothing);
  });

  it("counts nothing for a session the page doesn't own", async () => {
    const countOf = vi.fn(() => Promise.resolve(3));
    const { "sessions.closing": closing } = closeFactsHandlers({
      closeState: () => undefined,
      countOf,
    });
    expect(await closing({ id }, page)).toEqual(nothing);
    expect(countOf).not.toHaveBeenCalled();
  });
});
