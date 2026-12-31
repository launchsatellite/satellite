import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BridgeRequest } from "../shared/bridge-contract.ts";
import type { RunningCopy } from "./copy-follower.ts";
import type { WebReply } from "./web-api-client.ts";
import { z } from "zod";
import { createWebTerminals, type Emit, type WebSocketLike } from "./web-terminals.ts";

const place = "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11";
const id = "5d1f2a3b-3c1e-4c55-9a0e-7b1f0c524c5d";
const pass = { url: "wss://sb-1.vercel.run/", token: "a-stand-in-pass-for-tests" };
const session = {
  ...{ id, program: "claude", agent: "claude", workspace: "main", title: "", state: "running" },
  ...{ status: "needs-you", failure: null, reported: true, since: 7, activeAt: 1, createdAt: 1 },
  places: [],
} satisfies RunningCopy["sessions"][number];
const copy: RunningCopy = { id: place, session: "ses_1", isBusy: false, sessions: [session] };
const start = {
  ...{ id, program: "claude", resume: false, firstMessage: "Fix the cart", cols: 80, rows: 24 },
  workspace: { projectId: place, workspace: "main" },
} satisfies BridgeRequest<"terminal.start">;

class FakeSocket extends EventTarget implements WebSocketLike {
  binaryType: BinaryType = "blob";
  readonly sent: unknown[] = [];
  readonly close = vi.fn();
  send(data: unknown) {
    this.sent.push(data);
  }
  says(data: unknown) {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
}

function world() {
  const state: { copy: RunningCopy | null; isMade: boolean } = { copy, isMade: true };
  const sockets: FakeSocket[] = [];
  const addresses: string[] = [];
  const heard: unknown[] = [];
  const asked = vi.fn(() => Promise.resolve<WebReply<typeof pass>>({ ok: true, value: pass }));
  const tell = vi.fn(() => Promise.resolve<WebReply<null>>({ ok: true, value: null }));
  const lookAgain = vi.fn();
  const emit: Emit = (event, payload) => heard.push([event, payload]);
  const terminals = createWebTerminals(
    {
      running: (_, isSigningIn) => (state.isMade || isSigningIn === true ? state.copy : null),
      lookAgain,
    },
    { pass: asked, tell },
    (address) => {
      addresses.push(address);
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    emit,
    false,
  );
  return { state, sockets, addresses, heard, asked, tell, lookAgain, terminals };
}

async function opened(isListed = true) {
  const all = world();
  if (!isListed) all.state.copy = { ...copy, sessions: [] };
  const answer = all.terminals.start(start);
  await vi.advanceTimersByTimeAsync(0);
  expect(all.heard).toEqual([["terminal.line", { id, open: false }]]);
  all.sockets[0]?.dispatchEvent(new Event("open"));
  expect(await answer).toMatchObject({ ok: true });
  expect(all.heard.splice(0)).toEqual([
    ["terminal.line", { id, open: false }],
    ["terminal.line", { id, open: true }],
  ]);
  return all;
}

const drop = (socket: FakeSocket | undefined) => socket?.dispatchEvent(new Event("close"));
const exits = (heard: readonly unknown[]) => JSON.stringify(heard).includes("terminal.exit");

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("navigator", { onLine: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("createWebTerminals", () => {
  it("opens a copy's GitHub sign-in before its steps finished, and nothing else there", async () => {
    const { state, sockets, terminals } = world();
    state.isMade = false;
    expect(await terminals.start(start)).toMatchObject({ ok: false });
    const answer = terminals.start({
      id,
      program: "cloud-github",
      copy: place,
      cols: 80,
      rows: 12,
    });
    await vi.advanceTimersByTimeAsync(0);
    sockets[0]?.dispatchEvent(new Event("open"));
    expect(await answer).toMatchObject({ ok: true });
    const { args } = z
      .object({ args: z.tuple([z.string(), z.literal("open"), z.string()]) })
      .parse(JSON.parse(String(sockets[0]?.sent[0])));
    expect(JSON.parse(args[2])).toEqual({
      ...{ id: place, program: "github", agent: null, workspace: "main", command: null },
      firstMessage: null,
    });
  });

  it("starts the kit's own session and speaks bytes both ways", async () => {
    const { sockets, addresses, heard, terminals } = await opened();
    const [socket] = sockets;
    expect(addresses).toEqual([`${pass.url}?token=${pass.token}`]);
    expect(JSON.parse(String(socket?.sent[0]))).toMatchObject({
      ...{ type: "start", command: "node", cwd: "/vercel", cols: 80, rows: 24 },
      env: ["TERM=xterm-256color"],
      args: ["/vercel/.satellite/kit.mjs", "open", expect.stringContaining(id)],
    });
    const bytes = new TextEncoder().encode("é");
    socket?.says(bytes.slice(0, 1).buffer);
    socket?.says(bytes.slice(1).buffer);
    expect(heard).toEqual([["terminal.data", { id, data: "é" }]]);
    terminals.write({ id, data: "ls" });
    terminals.resize({ id, cols: 100, rows: 30 });
    expect(socket?.sent.slice(1)).toEqual([
      new TextEncoder().encode("ls"),
      JSON.stringify({ type: "resize", cols: 100, rows: 30 }),
    ]);
  });

  it("drops a text frame it can't read and ends on a real exit", async () => {
    const { sockets, heard } = await opened();
    const [socket] = sockets;
    socket?.says("not json");
    socket?.says(JSON.stringify({ type: "exit", code: "0" }));
    socket?.says(JSON.stringify({ type: "exit", code: 0, more: "x".repeat(1024 * 1024) }));
    expect(heard).toEqual([]);
    socket?.says(JSON.stringify({ type: "exit", code: 3 }));
    expect(heard).toEqual([["terminal.exit", { id, exitCode: 3, ending: "ended" }]]);
    expect(socket?.close).toHaveBeenCalledOnce();
  });

  it("never carries a line into a newer run of its copy", async () => {
    const { sockets, heard, asked, lookAgain } = await opened();
    const problem = { kind: "refused", code: "changed", message: "Moved." } as const;
    asked.mockResolvedValue({ ok: false, problem });
    drop(sockets[0]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(asked).toHaveBeenLastCalledWith(copy.id, copy.session, expect.anything());
    expect(sockets).toHaveLength(1);
    expect(exits(heard)).toBe(true);
    expect(lookAgain).toHaveBeenCalledOnce();
  });

  it("ends a line that floods the page faster than it draws", async () => {
    const { sockets, heard, terminals } = await opened();
    const [socket] = sockets;
    const flood = new Uint8Array(6 * 1024 * 1024).fill(97).buffer;
    socket?.says(flood);
    for (let acks = 0; acks < 96; acks += 1) terminals.ack({ id, chars: 65_536 });
    socket?.says(flood);
    expect(exits(heard)).toBe(false);
    socket?.says(flood);
    expect(exits(heard)).toBe(true);
    const drawn = heard.length;
    socket?.says(flood);
    expect(heard).toHaveLength(drawn);
    expect(drawn).toBeLessThan(230);
  });

  it("ends a line on one frame larger than it may hold unread, before reading it", async () => {
    const { sockets, heard } = await opened();
    sockets[0]?.says(new Uint8Array(8 * 1024 * 1024 + 1).buffer);
    expect(heard).toEqual([["terminal.exit", { id, exitCode: 1, ending: "unexpected" }]]);
  });

  it("takes no keys while the line is down and sends no first message twice", async () => {
    const { sockets, heard, terminals } = await opened(false);
    const said = (socket: FakeSocket | undefined) => String(socket?.sent[0]);
    expect(said(sockets[0])).toContain("Fix the cart");
    drop(sockets[0]);
    expect(heard).toEqual([["terminal.line", { id, open: false }]]);
    terminals.write({ id, data: "y" });
    await vi.advanceTimersByTimeAsync(1000);
    sockets[1]?.dispatchEvent(new Event("open"));
    expect(heard.at(-1)).toEqual(["terminal.line", { id, open: true }]);
    expect(said(sockets[1])).not.toContain("Fix the cart");
    expect(said(sockets[0])).not.toContain('\\"attach\\":true');
    expect(said(sockets[1])).toContain('\\"attach\\":true');
    expect(sockets[1]?.sent).toHaveLength(1);
  });

  it("waits for an act on its copy to end before it dials again", async () => {
    const { state, sockets, heard, asked } = await opened();
    state.copy = { ...copy, isBusy: true };
    drop(sockets[0]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toHaveBeenCalledOnce();
    expect(exits(heard)).toBe(false);
    state.copy = copy;
    await vi.advanceTimersByTimeAsync(1000);
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it("says a busy copy is busy, not asleep", async () => {
    const { state, terminals } = world();
    state.copy = { ...copy, isBusy: true };
    expect(await terminals.start(start)).toMatchObject({
      ok: false,
      error: { message: "Satellite is still working on that copy. Try again in a moment." },
    });
  });

  it("dials a dropped line again after 1, 3 and 10 seconds, then gives up", async () => {
    const { sockets, heard, asked } = await opened();
    for (const [index, wait] of [1000, 3000, 10_000].entries()) {
      drop(sockets.at(-1));
      await vi.advanceTimersByTimeAsync(wait - 1);
      expect(asked).toHaveBeenCalledTimes(index + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(asked).toHaveBeenCalledTimes(index + 2);
    }
    expect(exits(heard)).toBe(false);
    drop(sockets.at(-1));
    await vi.advanceTimersByTimeAsync(0);
    expect(exits(heard)).toBe(true);
  });

  it("asks for no pass during a pause Vercel asked for, and gives up when it never ends", async () => {
    const { sockets, heard, asked, terminals } = await opened();
    const problem = { kind: "limit", waitMs: 120_000 } as const;
    asked.mockResolvedValue({ ok: false, problem });
    drop(sockets[0]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(asked).toHaveBeenCalledTimes(2);
    terminals.seen(false);
    terminals.seen(true);
    await vi.advanceTimersByTimeAsync(119_999);
    expect(asked).toHaveBeenCalledTimes(2);
    for (const passes of [3, 4, 5]) {
      expect(exits(heard)).toBe(false);
      await vi.advanceTimersByTimeAsync(passes === 3 ? 1 : 120_000);
      expect(asked).toHaveBeenCalledTimes(passes);
    }
    await vi.advanceTimersByTimeAsync(120_000);
    expect(exits(heard)).toBe(true);
    expect(asked).toHaveBeenCalledTimes(6);
  });

  it("dials once after a pause, and not at all for a tab closed or a copy moved on meanwhile", async () => {
    for (const change of ["none", "closed", "moved"]) {
      const { state, sockets, asked, terminals } = await opened();
      const problem = { kind: "limit", waitMs: 120_000 } as const;
      asked.mockResolvedValueOnce({ ok: false, problem });
      drop(sockets[0]);
      await vi.advanceTimersByTimeAsync(1000);
      if (change === "closed") terminals.close({ id });
      if (change === "moved") state.copy = { ...copy, session: "ses_2" };
      await vi.advanceTimersByTimeAsync(120_000);
      expect([change, asked.mock.calls.length]).toEqual([change, change === "none" ? 3 : 2]);
    }
  });

  it("spends no try without a network and dials once it is back", async () => {
    const { sockets, heard, asked, terminals } = await opened();
    drop(sockets[0]);
    vi.stubGlobal("navigator", { onLine: false });
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(asked).toHaveBeenCalledOnce();
    expect(exits(heard)).toBe(false);
    vi.stubGlobal("navigator", { onLine: true });
    terminals.seen(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it("leaves a sleeping copy alone, with no pass, no dial and no write", async () => {
    const asleep = world();
    asleep.state.copy = null;
    expect(await asleep.terminals.start(start)).toEqual({
      ok: false,
      error: { code: "refused", message: "That copy is asleep. Wake it first." },
    });
    asleep.terminals.write({ id, data: "y" });
    expect(asleep.asked).not.toHaveBeenCalled();

    const { state, sockets, heard, asked, tell, terminals } = await opened();
    state.copy = null;
    terminals.look();
    expect(exits(heard)).toBe(true);
    terminals.write({ id, data: "\r" });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toHaveBeenCalledOnce();
    expect(tell).not.toHaveBeenCalled();
    expect(sockets.map(({ sent }) => sent.length)).toEqual([1]);
  });

  it("never follows a copy into another run by itself", async () => {
    const { state, sockets, heard, asked } = await opened();
    state.copy = { ...copy, session: "ses_2" };
    drop(sockets[0]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(asked).toHaveBeenCalledOnce();
    expect(exits(heard)).toBe(true);
  });

  it("waits with a dropped line while the page is hidden", async () => {
    const { sockets, asked, terminals } = await opened();
    terminals.seen(false);
    drop(sockets[0]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toHaveBeenCalledOnce();
    terminals.seen(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it("tells a key with the question it was seen under", async () => {
    const { terminals, tell } = await opened();
    terminals.write({ id, data: "x" });
    expect(tell).not.toHaveBeenCalled();
    terminals.write({ id, data: "\r" });
    terminals.write({ id, data: "\r" });
    expect(tell.mock.calls).toEqual([
      [{ call: "key", copy: place, session: "ses_1", id, name: "AnswerKey", since: 7 }],
    ]);
  });

  it("only attaches when a tab that closed starts again for a session still listed", async () => {
    const { state, sockets, terminals } = await opened(false);
    expect(String(sockets[0]?.sent[0])).toContain("Fix the cart");
    expect(String(sockets[0]?.sent[0])).not.toContain("attach");
    terminals.close({ id });
    state.copy = copy;
    const again = terminals.start(start);
    await vi.advanceTimersByTimeAsync(0);
    sockets[1]?.dispatchEvent(new Event("open"));
    expect(await again).toMatchObject({ ok: true });
    const frame = String(sockets[1]?.sent[0]);
    expect(frame).toContain('\\"attach\\":true');
    expect(frame).not.toContain("Fix the cart");
  });

  it("resumes a session listed asleep without its first message", async () => {
    const all = world();
    all.state.copy = { ...copy, sessions: [{ ...session, state: "asleep" }] };
    const started = all.terminals.start(start);
    await vi.advanceTimersByTimeAsync(0);
    all.sockets[0]?.dispatchEvent(new Event("open"));
    expect(await started).toMatchObject({ ok: true });
    const frame = String(all.sockets[0]?.sent[0]);
    expect(frame).not.toContain("attach");
    expect(frame).not.toContain("Fix the cart");
  });

  it("asks for no second pass once its tab closed", async () => {
    const { terminals, sockets, asked } = await opened();
    terminals.close({ id });
    drop(sockets[0]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toHaveBeenCalledOnce();
  });
});
