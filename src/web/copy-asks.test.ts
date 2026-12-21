import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CopyReport } from "../cloud/kit-calls.ts";
import type { WebCopy } from "../cloud/web-calls.ts";
import { createCopyAsks } from "./copy-asks.ts";
import { createCopyFollower } from "./copy-follower.ts";
import type { WebAskCall, WebProblem, WebReply } from "./web-api-client.ts";

const id = "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11";
const here = { workspace: { projectId: id, workspace: "main" } } as const;
const copy = {
  ...{ kind: "project", id, repository: "acme/shop", agent: "claude", quiet: "30m", keep: false },
  ...{ unpushed: "", state: "on", session: "ses_1", size: 2, region: "iad1" },
  ...{ network: { kind: "listed", hosts: [] }, confined: true },
  ...{ changedAt: 1, madeAt: 1, limitMs: 1, deletedAt: null },
} satisfies WebCopy;
const report: CopyReport = {
  ...{ version: "0", stamp: "0".repeat(64), at: 1, activeAt: 1, step: "ready", setup: "none" },
  ...{ setupCommand: "", variables: [], github: null, problem: null, workspaces: [], agents: [] },
  ...{ sessions: [], unpushed: null },
};
const notOn = { ok: false, error: { code: "refused", message: "That copy isn't on." } };
const stopped = { ok: false, error: { code: "refused", message: "That read was stopped." } };

async function asking(state: WebCopy["state"] = "on") {
  const waiting: ((reply: WebReply<never>) => void)[] = [];
  const sent: WebAskCall[] = [];
  const signals: (AbortSignal | undefined)[] = [];
  const no = (problem: WebProblem) => ({ ok: false, problem }) as const;
  const api = {
    list: () => Promise.resolve({ ok: true, value: [{ ...copy, state }] } as const),
    report: () => Promise.resolve({ ok: true, value: report } as const),
    base: () => Promise.resolve(no({ kind: "failed", message: "No." })),
    act: () => Promise.withResolvers<WebReply<null>>().promise,
    add: () => Promise.resolve(no({ kind: "failed", message: "No." })),
    pass: () => Promise.resolve(no({ kind: "failed", message: "No." })),
    tell: () => Promise.resolve({ ok: true, value: null } as const),
    ask: (asked: WebAskCall, _: unknown, signal?: AbortSignal) => {
      sent.push(asked);
      signals.push(signal);
      return new Promise<WebReply<never>>((resolve) => waiting.push(resolve));
    },
  };
  const follower = createCopyFollower(api);
  follower.seen(true);
  await vi.advanceTimersByTimeAsync(0);
  const answer = async (problem: WebProblem) => {
    waiting.shift()?.(no(problem));
    await vi.advanceTimersByTimeAsync(0);
  };
  return { asks: createCopyAsks(follower, api), follower, sent, signals, answer };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createCopyAsks", () => {
  it("reads nothing in a copy that is asleep or being acted on, and still stops a process", async () => {
    const asleep = await asking("asleep");
    expect(await asleep.asks.reads("files.list")({ ...here, folders: [""] })).toEqual(notOn);
    expect(await asleep.asks.processes({ copy: id })).toEqual(notOn);
    expect(await asleep.asks.stopProcess({ copy: id, pid: 7, started: 1 })).toEqual(notOn);
    const stopping = await asking();
    const stop = { copy: id, act: "stop", unpushed: "", size: null, madeAt: 1, since: 1 } as const;
    void stopping.follower.act(stop);
    expect(await stopping.asks.reads("files.list")({ ...here, folders: [""] })).toEqual(notOn);
    expect([...asleep.sent, ...stopping.sent]).toEqual([]);
    const changing = await asking();
    void changing.follower.tune({ copy: id, quiet: "15m", run: { madeAt: 1, since: 1 } });
    expect(await changing.asks.reads("files.list")({ ...here, folders: [""] })).toEqual(notOn);
    expect(await changing.asks.processes({ copy: id })).toEqual(notOn);
    void changing.asks.stopProcess({ copy: id, pid: 7, started: 1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(changing.sent.map(({ channel }) => channel)).toEqual(["processes.stop"]);
  });

  it("runs four reads at once in a copy and lets a stop pass them", async () => {
    const { asks, sent, answer } = await asking();
    for (const path of ["a", "b", "c", "d", "e"]) {
      void asks.reads("files.read")({ ...here, path, known: null });
    }
    void asks.stopProcess({ copy: id, pid: 7, started: 1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.map(({ channel }) => channel)).toEqual([
      ...Array<string>(4).fill("files.read"),
      "processes.stop",
    ]);
    await answer({ kind: "failed", message: "No." });
    expect(sent.at(-1)).toMatchObject({ copy: id, request: { path: "e" } });
  });

  it("keeps a copy's own refusal as its sentence and goes on asking", async () => {
    const { asks, sent, answer } = await asking();
    const refused = asks.reads("changes.list")({ ...here, view: "branch" });
    await vi.advanceTimersByTimeAsync(0);
    await answer({ kind: "refused", code: "copy-refused", message: "Your Vercel login ended." });
    expect(await refused).toMatchObject({ error: { message: "Your Vercel login ended." } });
    void asks.reads("changes.list")({ ...here, view: "branch" });
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(2);
  });

  it("asks nothing for as long as Vercel asked one read to pause", async () => {
    const { asks, sent, answer } = await asking();
    void asks.reads("changes.list")({ ...here, view: "branch" });
    await vi.advanceTimersByTimeAsync(0);
    await answer({ kind: "limit", waitMs: 120_000 });
    const list = asks.reads("files.list");
    expect(await list({ ...here, folders: [""] })).toMatchObject({ error: { code: "limit" } });
    await vi.advanceTimersByTimeAsync(119_000);
    expect(await list({ ...here, folders: [""] })).toMatchObject({ error: { code: "limit" } });
    await vi.advanceTimersByTimeAsync(1000);
    void list({ ...here, folders: [""] });
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(2);
  });

  it("stops no process during Vercel's pause, and a 429 on a stop starts it", async () => {
    const { asks, sent, answer } = await asking();
    const stop = { copy: id, pid: 7, started: 1 };
    void asks.stopProcess(stop);
    await vi.advanceTimersByTimeAsync(0);
    await answer({ kind: "limit", waitMs: 120_000 });
    expect(await asks.stopProcess(stop)).toMatchObject({ error: { code: "limit" } });
    expect(await asks.processes({ copy: id })).toMatchObject({ error: { code: "limit" } });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ session: "ses_1" });
  });

  it("lists again when the copy answers that its run changed", async () => {
    const { asks, follower, answer } = await asking();
    const lookAgain = vi.spyOn(follower, "lookAgain");
    const listed = asks.reads("changes.list")({ ...here, view: "branch" });
    await vi.advanceTimersByTimeAsync(0);
    await answer({ kind: "refused", code: "changed", message: "Moved." });
    expect(await listed).toMatchObject({ ok: false });
    expect(lookAgain).toHaveBeenCalledOnce();
  });

  it("walks one search at a time, drops a superseded one and waits for reads in flight", async () => {
    const { asks, follower, sent, signals, answer } = await asking();
    const first = asks.reads("files.find")({ ...here, query: "c" });
    await vi.advanceTimersByTimeAsync(0);
    const second = asks.reads("files.find")({ ...here, query: "ca" });
    await vi.advanceTimersByTimeAsync(0);
    const third = asks.reads("files.find")({ ...here, query: "car" });
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.map(({ request }) => request)).toEqual([{ ...here, query: "c" }]);
    expect(await second).toEqual(stopped);
    expect(signals).toEqual([undefined]);
    await answer({ kind: "failed", message: "Late." });
    expect(await first).toEqual(stopped);
    expect(sent.map(({ request }) => request)).toEqual([
      { ...here, query: "c" },
      { ...here, query: "car" },
    ]);
    const files = ["a", "b", "c"].map((path) =>
      asks.reads("files.read")({ ...here, path, known: null }),
    );
    await vi.advanceTimersByTimeAsync(0);
    const waiting = asks.reads("files.read")({ ...here, path: "d", known: null });
    follower.seen(false);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await waiting).toEqual(stopped);
    expect(sent).toHaveLength(5);
    for (let at = 0; at < 4; at += 1) await answer({ kind: "failed", message: "Cut." });
    expect(await Promise.all([third, ...files])).toEqual([stopped, stopped, stopped, stopped]);
    expect(await asks.reads("files.find")({ ...here, query: "cart" })).toEqual(stopped);
    expect(sent).toHaveLength(5);
  });
});
