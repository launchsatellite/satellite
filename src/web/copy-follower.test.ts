import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WebCopy } from "../cloud/web-calls.ts";
import { deckCopyId } from "../shared/deck.ts";
import { createCopyFollower, waitAfter } from "./copy-follower.ts";
import type { CopyReport } from "../cloud/kit-calls.ts";
import type { WebActCall, WebApi, WebProblem, WebReply } from "./web-api-client.ts";

const none: WebReply<readonly WebCopy[]> = { ok: true, value: [] };
const no = (problem: WebProblem) => ({ ok: false, problem }) as const;
const id = "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11";
const copy = {
  ...{ kind: "project", id, repository: "acme/shop", agent: "claude", quiet: "30m", keep: false },
  ...{ unpushed: "old/branch", state: "on", session: "ses_1", size: 2, region: "iad1" },
  ...{ network: { kind: "listed", hosts: [] }, confined: true },
  ...{ changedAt: 1, madeAt: 1, limitMs: 1, deletedAt: null },
} satisfies WebCopy;
const reportWith = (...names: string[]): CopyReport => ({
  ...{ version: "0", stamp: "0".repeat(64), at: 1, activeAt: 1, step: "ready", setup: "none" },
  ...{ setupCommand: "", variables: [], github: null, problem: null, workspaces: [], agents: [] },
  ...{ sessions: [], unpushed: { names, more: 0 } },
});
const failed = { kind: "failed", message: "Down." } as const;

function followed(first: WebReply<readonly WebCopy[]> = none) {
  const world = { reply: first };
  const list = vi.fn(() => Promise.resolve(world.reply));
  const follower = createCopyFollower(apiWith({ list }));
  follower.seen(true);
  return { world, list, follower };
}

function apiWith(changed: Partial<WebApi>): WebApi {
  return {
    list: () => Promise.resolve(none),
    report: () => Promise.resolve({ ok: true, value: reportWith() }),
    base: () => Promise.resolve({ ok: true, value: { ready: true, agents: [], plan: "pro" } }),
    act: () => Promise.resolve({ ok: true, value: null }),
    add: () => Promise.resolve(no(failed)),
    pass: () => Promise.resolve(no(failed)),
    tell: () => Promise.resolve({ ok: true, value: null }),
    ask: () => Promise.resolve(no(failed)),
    ...changed,
  };
}

async function managed(changed: Partial<WebApi> = {}, first: readonly WebCopy[] = [copy]) {
  const world = { copies: first };
  const list = vi.fn(() => Promise.resolve({ ok: true, value: world.copies } as const));
  const follower = createCopyFollower(apiWith({ list, ...changed }));
  follower.seen(true);
  await vi.advanceTimersByTimeAsync(0);
  const act = (act: "stop" | "remove", unpushed = "", place = id) =>
    follower.act({ copy: place, act, unpushed, size: null, madeAt: 1 });
  return { world, list, follower, act, shown: () => follower.read().copies?.[0] };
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
    const list = (signal: AbortSignal) => {
      signals.push(signal);
      return new Promise<WebReply<readonly WebCopy[]>>((resolve) => answers.push(resolve));
    };
    const follower = createCopyFollower(apiWith({ list }));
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

describe("the copies it shows", () => {
  it("drops a report once the next one fails and falls back to the list's own note", async () => {
    let reply: WebReply<CopyReport> = { ok: true, value: reportWith("fix/login") };
    const { shown } = await managed({ report: () => Promise.resolve(reply) });
    expect(shown()).toMatchObject({ step: "ready", unpushed: "fix/login", problem: null });
    reply = no(failed);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(shown()).toMatchObject({ step: null, unpushed: "? old/branch", problem: "Down." });
    reply = no({ kind: "refused", code: "asleep", message: "Not on." });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(shown()).toMatchObject({ step: null, problem: null });
  });

  it("lets a newer list win over a report of the run before it", async () => {
    const answers: ((reply: WebReply<CopyReport>) => void)[] = [];
    const { world, shown, follower } = await managed({
      report: () => new Promise((resolve) => answers.push(resolve)),
    });
    world.copies = [{ ...copy, state: "asleep", unpushed: "fix/login" }];
    await vi.advanceTimersByTimeAsync(60_000);
    answers[0]?.({ ok: true, value: reportWith("old/branch") });
    await vi.advanceTimersByTimeAsync(0);
    expect(shown()).toMatchObject({ state: "asleep", step: null, unpushed: "fix/login" });
    world.copies = [];
    await vi.advanceTimersByTimeAsync(60_000);
    expect(follower.read().copies).toEqual([]);
  });

  it("runs one act per copy and shows it until a list that began after it", async () => {
    const ends: ((reply: WebReply<null>) => void)[] = [];
    const sent: WebActCall[] = [];
    const { world, list, shown, act, follower } = await managed({
      act: (call) => {
        sent.push(call);
        return new Promise((resolve) => ends.push(resolve));
      },
    });
    const first = act("stop");
    expect(shown()?.state).toBe("stopping");
    expect(await act("remove")).toMatchObject({ ok: false, error: { code: "limit" } });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(shown()?.state).toBe("stopping");
    expect(follower.read().busy).toEqual(new Set([id]));
    world.copies = [{ ...copy, state: "asleep" }];
    const asked = list.mock.calls.length;
    ends[0]?.({ ok: true, value: null });
    expect(await first).toEqual({ ok: true, value: {} });
    expect(list).toHaveBeenCalledTimes(asked + 1);
    expect(shown()?.state).toBe("asleep");
    expect(follower.read().busy.size).toBe(0);
    expect(sent).toEqual([{ call: "stop", copy: id, state: "on", session: "ses_1", madeAt: 1 }]);
  });

  it("knows the new names once a removal is refused over them", async () => {
    let names = ["fix/login"];
    const { shown, act } = await managed({
      report: () => Promise.resolve({ ok: true, value: reportWith(...names) }),
      act: () => Promise.resolve(no({ kind: "refused", code: "changed", message: "Look again." })),
    });
    names = ["fix/login", "feat/cart"];
    const answer = await act("remove", "fix/login");
    expect(answer).toMatchObject({ ok: false, error: { message: "Look again." } });
    expect(shown()).toMatchObject({ state: "on", unpushed: "fix/login feat/cart" });
  });

  it("asks a copy in front that answers at once, or sleeps, only every few seconds", async () => {
    const report = vi.fn(() =>
      Promise.resolve<WebReply<CopyReport>>({ ok: true, value: reportWith() }),
    );
    const { follower, list } = await managed({ report });
    follower.follow(id);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(report.mock.calls.length).toBeLessThan(13);
    report.mockClear();
    list.mockClear();
    report.mockResolvedValue(no({ kind: "refused", code: "asleep", message: "Asleep." }));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(report.mock.calls.length).toBeLessThan(8);
    expect(list.mock.calls.length).toBeGreaterThan(0);
    expect(list.mock.calls.length).toBeLessThan(5);
  });

  it("keeps Vercel's pause after an act met it and asks again by itself", async () => {
    const { list, act, shown, follower } = await managed({
      act: () => Promise.resolve(no({ kind: "limit", waitMs: 120_000 })),
    });
    expect(await act("stop")).toMatchObject({ error: { code: "limit" } });
    expect(shown()?.state).toBe("on");
    expect(follower.read().busy.size).toBe(0);
    await vi.advanceTimersByTimeAsync(119_000);
    expect(list).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("acts on the Deck's copy under the name the function knows", async () => {
    const sent: WebActCall[] = [];
    const deck = { ...copy, kind: "deck", id: "deck", repository: null } as const;
    const { act, shown } = await managed(
      {
        act: (call) => {
          sent.push(call);
          return Promise.resolve({ ok: true, value: null });
        },
      },
      [deck],
    );
    expect(shown()).toMatchObject({ id: deckCopyId, repository: null, unpushed: "" });
    await act("remove", "", deckCopyId);
    expect(sent).toMatchObject([{ call: "remove", copy: "deck", unpushed: "" }]);
  });

  it("changes a copy in the run the page saw, keeps it open and answers with what it then says", async () => {
    const sent: WebActCall[] = [];
    const asked: (string | null)[] = [];
    const ended = Promise.withResolvers<WebReply<null>>();
    const variables = [{ name: "LOG_LEVEL", value: "debug" }];
    const { follower, shown } = await managed({
      act: (call) => {
        sent.push(call);
        return ended.promise;
      },
      report: (_, since) => {
        asked.push(since);
        const held = sent.length === 0 ? [] : variables;
        return Promise.resolve({ ok: true, value: { ...reportWith(), variables: held } });
      },
    });
    follower.follow(id);
    await vi.advanceTimersByTimeAsync(2000);
    const kept = follower.keepVariables({ copy: id, variables });
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual([
      { call: "variables", copy: id, state: "on", session: "ses_1", madeAt: 1, variables },
    ]);
    expect(follower.read().opened.has(id)).toBe(true);
    expect(follower.running(id)?.isBusy).toBe(false);
    expect(shown()).toMatchObject({ state: "on", step: "ready", variables: [] });
    expect(await follower.setUp({ copy: id, setup: "npm ci" })).toMatchObject({ ok: false });
    asked.length = 0;
    ended.resolve({ ok: true, value: null });
    expect(await kept).toEqual({ ok: true, value: {} });
    expect(asked[0]).toBeNull();
    expect(shown()).toMatchObject({ step: "ready", variables });
  });

  it("wakes a sleeping copy only to change Keep, and sends nothing inside it", async () => {
    const asleep = { ...copy, state: "asleep", deletedAt: 5 } satisfies WebCopy;
    const act = vi.fn<WebApi["act"]>(() => new Promise(() => undefined));
    const states = [];
    for (const asked of [{ quiet: "15m" }, { keep: false }, { keep: true }] as const) {
      const { follower, shown } = await managed({ act }, [asleep]);
      expect((await follower.setUp({ copy: id, setup: "npm ci" })).ok).toBe(false);
      expect((await follower.keepVariables({ copy: id, variables: [] })).ok).toBe(false);
      void follower.tune({ copy: id, ...asked });
      states.push(shown()?.state);
    }
    expect(states).toEqual(["asleep", "asleep", "waking"]);
    expect(act.mock.calls.map(([{ call }]) => call)).toEqual(["tune", "tune", "tune"]);
    const { follower } = await managed({ act }, [{ ...asleep, kind: "deck", id: "deck" }]);
    void follower.tune({ copy: deckCopyId, keep: true });
    expect(act.mock.lastCall?.[0]).toMatchObject({ copy: "deck", session: "ses_1", keep: true });
  });
});

describe("adding a copy", () => {
  const other = { ...copy, id: "1c7a3e1f-7b4d-4d2f-8b63-1d9a6e4c8b22", repository: "acme/new" };
  const choices = { agent: "claude", size: 2, quiet: "30m", setup: "" } as const;
  const asked = { call: "add", repository: "acme/new", ...choices } as const;

  it("sends one at a time and holds the new copy before the next list", async () => {
    const ends: ((reply: WebReply<WebCopy>) => void)[] = [];
    const add = vi.fn(() => new Promise<WebReply<WebCopy>>((resolve) => ends.push(resolve)));
    const { follower, world } = await managed({ add });
    const first = follower.add(asked);
    expect(follower.read().adding).toEqual({ name: "acme/new", problem: null });
    expect(await follower.add(asked)).toMatchObject({ ok: false, error: { code: "limit" } });
    expect(add).toHaveBeenCalledTimes(1);
    world.copies = [copy, other];
    ends[0]?.({ ok: true, value: other });
    expect(await first).toEqual({ ok: true, value: { id: other.id } });
    expect(follower.read().adding).toBeNull();
    expect(follower.read().copies?.map(({ id }) => id)).toContain(other.id);
  });

  it("looks for the copy again soon after its answer was lost", async () => {
    const { follower, list, world } = await managed({ add: () => Promise.resolve(no(failed)) });
    const asks = list.mock.calls.length;
    expect(await follower.add(asked)).toMatchObject({ ok: false, error: { code: "failed" } });
    expect(list).toHaveBeenCalledTimes(asks + 1);
    expect(follower.read().adding?.problem).toContain("may still be made");
    world.copies = [copy, other];
    await vi.advanceTimersByTimeAsync(10_000);
    expect(follower.read().copies).toHaveLength(2);
  });

  it("takes a copy the list already shows for the one whose answer was lost", async () => {
    const { follower, world } = await managed({ add: () => Promise.resolve(no(failed)) });
    world.copies = [copy, other];
    expect(await follower.add(asked)).toEqual({ ok: true, value: { id: other.id } });
    expect(follower.read().adding).toBeNull();
  });

  it("says only the function's own words when it refused", async () => {
    const refusal = { kind: "refused", code: "refused", message: "No base." } as const;
    const { follower } = await managed({ add: () => Promise.resolve(no(refusal)) });
    await follower.add({ call: "add-deck" });
    expect(follower.read().adding).toEqual({ name: "deck", problem: "No base." });
  });
});
