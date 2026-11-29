import { describe, expect, it, vi } from "vitest";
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
  }[] = [];
  const terminals = createTerminals(() => {
    const child: (typeof children)[number] = {
      posted: [],
      kill: vi.fn(),
      tell: vi.fn(),
      exit: vi.fn(),
    };
    children.push(child);
    return {
      pid: 4000 + children.length,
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

const started = (launch: string) => ({ kind: "started", launch, pid: 51, before: 10, after: 11 });

describe("createTerminals", () => {
  it("posts a start only once the process is ready, with a kill queued behind it", async () => {
    const { terminals, children } = setup();
    const terminal = terminals.start(options);
    terminal.resize(100, 30);
    const killed = terminal.kill();
    expect(children[0]?.posted).toEqual([]);
    children[0]?.tell({ kind: "ready" });
    expect(children[0]?.posted).toMatchObject([
      { kind: "start", launch: terminal.launch, cols: 100, rows: 30 },
      { kind: "kill", launch: terminal.launch },
    ]);
    expect(terminal.host).toBe(4001);
    children[0]?.tell({ kind: "killed", launch: terminal.launch });
    await killed;
  });

  it("fails a start and loses nothing when the process ends before it is ready", async () => {
    const { terminals, children } = setup();
    const terminal = terminals.start(options);
    const events = heard(terminal);
    children[0]?.exit();
    expect(await terminal.started).toBe(false);
    expect(events).toEqual([]);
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
    children[0]?.tell({ kind: "pid", launch, pid: 52, after: 20 });
    expect(await terminal.started).toBe(true);
    expect([terminal.pid, terminal.before, terminal.after]).toEqual([52, 10, 20]);
    children[0]?.tell({ kind: "exit", launch, signal: null });
    children[0]?.tell({ kind: "data", launch, data: "hi", more: 1 });
    children[0]?.tell({ kind: "data", launch, data: "hi" });
    children[0]?.tell({ kind: "unconfirmed", launch });
    children[0]?.tell({ kind: "exit", launch, exitCode: 0, signal: null });
    expect(events).toEqual(["data hi", "lost"]);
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
