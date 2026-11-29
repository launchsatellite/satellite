import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTerminals, type Terminal } from "./terminal-client.ts";
import type { TerminalRequest } from "./terminal-messages.ts";

const options = {
  command: { file: "claude", args: [] },
  args: ["--session-id"],
  cwd: "/work",
  cols: 80,
  rows: 24,
  env: { PATH: "/usr/bin" },
};

function setup() {
  const children: {
    posted: TerminalRequest[];
    kill: () => void;
    tell: (message: unknown) => void;
    exit: () => void;
    gone?: boolean;
  }[] = [];
  const terminals = createTerminals(() => {
    const child: (typeof children)[number] = {
      posted: [],
      kill: vi.fn(),
      tell: vi.fn(),
      exit: vi.fn(),
    };
    children.push(child);
    const id = 4000 + children.length;
    return {
      get pid() {
        return child.gone === true ? 0 : id;
      },
      post: (request) => {
        child.posted.push(request);
      },
      onMessage: (listener) => {
        child.tell = listener;
      },
      onExit: (listener) => {
        child.exit = listener;
      },
      kill: child.kill,
    };
  });
  return { terminals, children };
}

function heard(terminal: Terminal): string[] {
  const events: string[] = [];
  terminal.onData((data) => events.push(`data ${data}`));
  terminal.onExit((code) => events.push(`exit ${String(code)}`));
  terminal.onLost(() => events.push("lost"));
  return events;
}

const now = 1_800_000_000_000;
const started = (launch: string) => ({
  kind: "started",
  launch,
  pid: 51,
  before: now,
  after: now,
});

describe("createTerminals", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("refuses a start that doesn't fit before it forks, without naming what was in it", () => {
    const { terminals, children } = setup();
    expect(() => terminals.start({ ...options, args: ["x".repeat(1024 * 1024 + 1)] })).toThrow(
      /^That start doesn't fit its limits\.$/,
    );
    expect(children).toEqual([]);
  });

  it("posts a start only once the process is ready, and a kill behind it", async () => {
    const { terminals, children } = setup();
    const terminal = terminals.start(options);
    terminal.resize(100, 30);
    expect(children[0]?.posted).toEqual([]);
    children[0]?.tell({ kind: "ready" });
    const killed = terminal.kill();
    expect(children[0]?.posted).toMatchObject([
      { kind: "start", launch: terminal.launch, cols: 100, rows: 30 },
      { kind: "kill", launch: terminal.launch },
    ]);
    expect(terminal.host).toBe(4001);
    children[0]?.tell({ kind: "killed", launch: terminal.launch });
    await killed;
  });

  it("never posts a start that was killed before the process was ready", async () => {
    const { terminals, children } = setup();
    const terminal = terminals.start(options);
    const events = heard(terminal);
    await terminal.kill();
    expect(await terminal.started).toBe(false);
    children[0]?.tell({ kind: "ready" });
    children[0]?.exit();
    expect(children[0]?.posted).toEqual([]);
    expect(events).toEqual([]);
  });

  it("fails a start and loses nothing when the process ends before it is ready", async () => {
    const { terminals, children } = setup();
    const terminal = terminals.start(options);
    const events = heard(terminal);
    children[0]?.exit();
    expect(await terminal.started).toBe(false);
    expect(events).toEqual([]);
  });

  it("posts nothing to a process that is already gone, so the start only fails", async () => {
    for (const readyFirst of [true, false]) {
      const { terminals, children } = setup();
      const earlier = terminals.start(options);
      const [child] = children;
      if (readyFirst) child?.tell({ kind: "ready" });
      if (child !== undefined) child.gone = true;
      const terminal = readyFirst ? terminals.start(options) : earlier;
      if (!readyFirst) child?.tell({ kind: "ready" });
      child?.exit();
      expect(await terminal.started).toBe(false);
      expect(child?.posted).toHaveLength(readyFirst ? 1 : 0);
    }
  });

  it("loses a posted start without an exit, and starts a new process that hears nothing old", async () => {
    const { terminals, children } = setup();
    const before = terminals.start(options);
    const events = heard(before);
    children[0]?.tell({ kind: "ready" });
    children[0]?.exit();
    expect(await before.started).toBe(true);
    expect(before.before).toBeNull();
    expect(children).toHaveLength(1);
    const next = terminals.start(options);
    const nextEvents = heard(next);
    expect(children).toHaveLength(2);
    children[1]?.tell({ kind: "ready" });
    children[0]?.tell({ kind: "exit", launch: next.launch, exitCode: 0, signal: null });
    children[1]?.tell({ kind: "exit", launch: before.launch, exitCode: 0, signal: null });
    expect(events).toEqual(["lost"]);
    expect(nextEvents).toEqual([]);
  });

  it("refuses a message that doesn't fit, and takes an unconfirmed end as a loss", async () => {
    const { terminals, children } = setup();
    const terminal = terminals.start(options);
    const events = heard(terminal);
    const { launch } = terminal;
    children[0]?.tell({ kind: "ready" });
    children[0]?.tell(started(launch));
    expect(await terminal.started).toBe(true);
    expect(terminal.before).not.toBeNull();
    children[0]?.tell({ kind: "exit", launch, signal: null });
    children[0]?.tell({ kind: "data", launch, data: "hi", more: 1 });
    children[0]?.tell({ kind: "data", launch, data: "hi" });
    children[0]?.tell({ kind: "unconfirmed", launch });
    children[0]?.tell({ kind: "exit", launch, exitCode: 0, signal: null });
    expect(events).toEqual(["data hi", "lost"]);
    expect([terminal.pid, terminal.before, terminal.after]).toEqual([51, null, null]);
  });

  it("takes an id once, only after the start was answered, and a start's answer once", () => {
    const { terminals, children } = setup();
    const terminal = terminals.start(options);
    const { launch } = terminal;
    const known = () => [terminal.pid, terminal.before, terminal.after];
    children[0]?.tell({ kind: "ready" });
    children[0]?.tell({ kind: "pid", launch, pid: 50, after: now });
    expect(known()).toEqual([0, null, null]);
    children[0]?.tell({ ...started(launch), pid: 0 });
    vi.setSystemTime(now + 5);
    children[0]?.tell({ kind: "pid", launch, pid: 51, after: now + 5 });
    children[0]?.tell({ kind: "pid", launch, pid: 52, after: now + 4 });
    children[0]?.tell({ ...started(launch), pid: 53 });
    expect(known()).toEqual([51, now, now + 5]);
  });

  it.each([
    ["a clock 100 ms behind", now + 5, now - 100, now - 98, [now, now]],
    ["a clock 100 ms ahead", now + 5, now + 103, now + 105, [now + 5, now + 5]],
    ["a clock 101 ms behind", now + 5, now - 101, now, [null, null]],
    ["a clock 101 ms ahead", now + 5, now, now + 106, [null, null]],
    ["an end before its launch", now + 5, now + 1, now, [null, null]],
    ["this clock moved back", now - 1, now, now, [null, null]],
  ])("checks and clamps the times for %s", (_, heardAt, before, after, kept) => {
    const { terminals, children } = setup();
    const terminal = terminals.start(options);
    children[0]?.tell({ kind: "ready" });
    vi.setSystemTime(heardAt);
    children[0]?.tell({ ...started(terminal.launch), before, after });
    expect([terminal.before, terminal.after]).toEqual(kept);
  });

  it("keeps the times when a late id comes from a clock that runs behind", () => {
    const { terminals, children } = setup();
    const terminal = terminals.start(options);
    const { launch } = terminal;
    children[0]?.tell({ kind: "ready" });
    children[0]?.tell({ ...started(launch), pid: 0, before: now - 15, after: now - 15 });
    vi.setSystemTime(now + 5);
    children[0]?.tell({ kind: "pid", launch, pid: 51, after: now - 10 });
    expect([terminal.pid, terminal.before, terminal.after]).toEqual([51, now, now]);
  });

  it("reports a failure after the start was answered as an exit, and nothing once ended", () => {
    const { terminals, children } = setup();
    const failing = terminals.start(options);
    const failed = heard(failing);
    const running = heard(terminals.start(options));
    children[0]?.tell({ kind: "ready" });
    children[0]?.tell({ ...started(failing.launch), pid: 0 });
    children[0]?.tell({ kind: "failed", launch: failing.launch });
    terminals.end();
    children[0]?.exit();
    expect(children[0]?.kill).toHaveBeenCalledTimes(1);
    expect(failed).toEqual(["exit 1"]);
    expect(running).toEqual([]);
  });
});
