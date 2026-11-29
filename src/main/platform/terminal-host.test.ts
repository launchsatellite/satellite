import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProcessEntry } from "./process-table.ts";
import type { PtyProcess } from "./pty.ts";
import { createTerminalHost } from "./terminal-host.ts";
import type { TerminalNews } from "./terminal-messages.ts";

const first = "0b9d6c1e-2f3a-4b5c-8d7e-9f0a1b2c3d4e";
const second = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const start = {
  kind: "start",
  launch: first,
  command: { file: "C:\\Tools\\Claude.exe", args: [] },
  args: [],
  cwd: "/work",
  cols: 80,
  rows: 24,
  env: { PATH: "/usr/bin" },
};

function row(pid: number, changed: Partial<ProcessEntry> = {}): ProcessEntry {
  return {
    pid,
    parent: process.pid,
    group: 0,
    identity: String(pid),
    started: Date.now(),
    defunct: false,
    name: "claude",
    command: "claude.exe",
    ...changed,
  };
}

function setup(platform: NodeJS.Platform = "win32") {
  const posted: TerminalNews[] = [];
  const ptys: {
    pid: number;
    paused: boolean;
    print: (data: string) => void;
    exit: (code: number | undefined) => void;
  }[] = [];
  const read = vi.fn<() => Promise<ProcessEntry[]>>(() => Promise.resolve([row(1, { parent: 0 })]));
  const spawn = vi.fn((): PtyProcess => {
    const fake: (typeof ptys)[number] = {
      pid: 0,
      paused: false,
      print: vi.fn(),
      exit: vi.fn(),
    };
    ptys.push(fake);
    return {
      get pid() {
        return fake.pid;
      },
      write: vi.fn(),
      resize: vi.fn(),
      pause: () => {
        fake.paused = true;
      },
      resume: () => {
        fake.paused = false;
      },
      kill: () => Promise.resolve(),
      onData: (listener) => {
        fake.print = listener;
      },
      onExit: (listener) => {
        fake.exit = (code) => {
          listener(code, undefined);
        };
      },
    };
  });
  const gone = vi.fn<(pid: number) => boolean>(() => true);
  const receive = createTerminalHost({
    post: (news) => {
      posted.push(news);
    },
    spawn,
    readTable: read,
    gone,
    platform,
    connectBoundMs: 5500,
  });
  const kinds = () => posted.map(({ kind }) => kind);
  return { posted, ptys, read, spawn, gone, receive, kinds };
}

describe("createTerminalHost", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "performance"],
      fakeNodeBuiltins: true,
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("ignores a message that doesn't fit", () => {
    const { receive, spawn, posted } = setup();
    receive({ ...start, extra: true });
    receive({ ...start, cols: 100_000 });
    receive({ kind: "kill" });
    expect(spawn).not.toHaveBeenCalled();
    expect(posted).toEqual([]);
  });

  it("sends the process id again once it is known", async () => {
    const { receive, ptys, posted } = setup();
    receive(start);
    expect(posted[0]).toMatchObject({ kind: "started", pid: 0 });
    if (ptys[0] !== undefined) ptys[0].pid = 51;
    await vi.advanceTimersByTimeAsync(50);
    expect(posted[1]).toMatchObject({ kind: "pid", launch: first, pid: 51 });
  });

  it("pauses until output is acknowledged, resumes for a kill, and sends the rest before the exit", async () => {
    const { receive, ptys, posted, kinds } = setup("darwin");
    receive(start);
    const pty = ptys[0];
    if (pty !== undefined) pty.pid = 51;
    const printed = "x".repeat(300_000);
    pty?.print(printed);
    expect(pty?.paused).toBe(true);
    for (const news of [...posted]) {
      if (news.kind === "data") receive({ kind: "ack", launch: first, chars: news.data.length });
    }
    expect(pty?.paused).toBe(false);
    pty?.print("last");
    pty?.exit(0);
    expect(kinds().slice(-3)).toEqual(["data", "pid", "exit"]);
    const sent = posted.flatMap((news) => (news.kind === "data" ? [news.data] : []));
    expect(sent.join("")).toBe(`${printed}last`);
    receive({ ...start, launch: second });
    ptys[1]?.print(printed);
    receive({ kind: "kill", launch: second });
    expect(ptys[1]?.paused).toBe(false);
    ptys[1]?.exit(0);
    await vi.advanceTimersByTimeAsync(50);
    expect(kinds()).toContain("killed");
  });

  it("never takes an exit without a code as an end", () => {
    const { receive, ptys, kinds } = setup();
    receive(start);
    if (ptys[0] !== undefined) ptys[0].pid = 51;
    ptys[0]?.exit(undefined);
    expect(kinds()).toEqual(["started", "pid", "unconfirmed"]);
  });

  it("never takes an exit code as an end while something still runs under the id", () => {
    const { receive, ptys, gone, kinds } = setup("linux");
    gone.mockReturnValue(false);
    receive(start);
    if (ptys[0] !== undefined) ptys[0].pid = 51;
    ptys[0]?.exit(0);
    expect(gone).toHaveBeenCalledWith(51);
    expect(kinds()).toEqual(["started", "pid", "unconfirmed"]);
  });

  it.each<[string, "failed" | "unconfirmed"]>([
    ["File not found: C:\\Tools\\Claude.exe", "failed"],
    ["TTY initialization failed: uv_tty_init returned EMFILE", "unconfirmed"],
  ])("answers a start that threw %s", (message, answer) => {
    const { receive, spawn, posted } = setup();
    spawn.mockImplementationOnce(() => {
      throw new Error(message);
    });
    receive(start);
    expect(posted).toEqual([{ kind: answer, launch: first }]);
  });

  it("reports a start that failed with an error number without looking for a child", () => {
    const { receive, ptys, read, kinds } = setup();
    receive(start);
    ptys[0]?.exit(2);
    expect(kinds()).toEqual(["started", "failed"]);
    expect(read).not.toHaveBeenCalled();
  });

  it.each<[string, ProcessEntry[], "failed" | "unconfirmed"]>([
    ["no child", [row(1, { parent: 0 }), row(60, { name: "node" })], "failed"],
    ["a matching child started before the launch", [row(60, { started: 1 })], "unconfirmed"],
    ["an unreadable table", [], "unconfirmed"],
  ])("settles a start without an error number by %s", async (_, table, answer) => {
    const { receive, ptys, read, kinds } = setup();
    read.mockResolvedValue(table);
    receive(start);
    ptys[0]?.exit(-1);
    await vi.advanceTimersByTimeAsync(0);
    expect(kinds()).toEqual(["started", answer]);
  });

  it("waits for another terminal's id before it judges a child", async () => {
    const { receive, ptys, read, kinds } = setup();
    read.mockResolvedValue([row(61)]);
    receive(start);
    receive({ ...start, launch: second });
    ptys[0]?.exit(-1);
    await vi.advanceTimersByTimeAsync(100);
    expect(kinds()).not.toContain("failed");
    if (ptys[1] !== undefined) ptys[1].pid = 61;
    await vi.advanceTimersByTimeAsync(100);
    expect(kinds()).toContain("failed");
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("stays unconfirmed when another terminal's id never arrives", async () => {
    const { receive, ptys, read, kinds } = setup();
    read.mockResolvedValue([row(61)]);
    receive(start);
    receive({ ...start, launch: second });
    ptys[0]?.exit(-1);
    await vi.advanceTimersByTimeAsync(5600);
    expect(kinds()).toContain("unconfirmed");
  });

  it.each([
    ["left by a terminal that ended without an id", 0],
    ["under the reused id of one that ended before the read", 61],
  ])("lets a child %s keep the hold", async (_, pid) => {
    const { receive, ptys, read, posted } = setup();
    read.mockResolvedValue([row(61)]);
    receive(start);
    receive({ ...start, launch: second });
    if (ptys[1] !== undefined) ptys[1].pid = pid;
    ptys[1]?.exit(0);
    ptys[0]?.exit(-1);
    await vi.advanceTimersByTimeAsync(0);
    expect(posted.at(-1)).toEqual({ kind: "unconfirmed", launch: first });
  });
});
