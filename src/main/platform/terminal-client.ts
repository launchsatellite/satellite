import { randomUUID } from "node:crypto";
import {
  terminalNews,
  terminalRequest,
  type TerminalNews,
  type TerminalRequest,
  type TerminalStart,
} from "./terminal-messages.ts";

export interface TerminalChild {
  readonly pid: number;
  post(request: TerminalRequest): void;
  onMessage(listener: (message: unknown) => void): void;
  onExit(listener: () => void): void;
  kill(): void;
}

export interface Terminal {
  readonly launch: string;
  readonly host: number;
  readonly pid: number;
  readonly before: number | null;
  readonly after: number | null;
  readonly started: Promise<boolean>;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  ack(chars: number): void;
  kill(): Promise<void>;
  onData(listener: (data: string) => void): void;
  onExit(listener: (exitCode: number, signal: number | undefined) => void): void;
  onLost(listener: () => void): void;
}

export interface Terminals {
  start(options: Omit<TerminalStart, "kind" | "launch">): Terminal;
  end(): void;
}

interface Host {
  readonly child: TerminalChild;
  readonly terminals: Map<string, Entry>;
  pid: number;
  ready: boolean;
  over: boolean;
}

interface Entry {
  readonly terminal: Terminal;
  send(): void;
  hear(news: Exclude<TerminalNews, { kind: "ready" }>): void;
  lose(): void;
}

const clockDifferenceMs = 100;

function createEntry(host: Host, request: TerminalStart): Entry {
  const { launch } = request;
  const started = Promise.withResolvers<boolean>();
  const killed = Promise.withResolvers<undefined>();
  let pid = 0;
  let before: number | null = null;
  let after: number | null = null;
  let killing = false;
  let posted = false;
  let postedAt = 0;
  let noted = 0;
  let answered = false;
  let over = false;
  let data: (data: string) => void = () => undefined;
  let exit: (exitCode: number, signal: number | undefined) => void = () => undefined;
  let lost: () => void = () => undefined;

  const finish = () => {
    over = true;
    if (!killing) host.terminals.delete(launch);
  };
  const post = (message: TerminalRequest) => {
    if (posted && !over && !host.over) host.child.post(message);
  };
  const fail = () => {
    finish();
    if (answered) exit(1, undefined);
    else started.resolve(false);
  };
  const lose = () => {
    if (over) {
      killed.resolve(undefined);
    } else if (posted) {
      finish();
      lost();
      started.resolve(true);
    } else {
      fail();
    }
  };
  const keepTimes = (to: number) => {
    const now = Date.now();
    const fit =
      postedAt <= now &&
      noted <= to &&
      postedAt - noted <= clockDifferenceMs &&
      to - now <= clockDifferenceMs;
    const clamp = (time: number) => Math.min(Math.max(time, postedAt), now);
    before = fit ? clamp(noted) : null;
    after = fit ? clamp(to) : null;
  };

  return {
    terminal: {
      launch,
      get host() {
        return host.pid;
      },
      get pid() {
        return pid;
      },
      get before() {
        return before;
      },
      get after() {
        return after;
      },
      started: started.promise,
      write(text) {
        post({ kind: "write", launch, data: text });
      },
      resize(cols, rows) {
        if (!posted) Object.assign(request, { cols, rows });
        post({ kind: "resize", launch, cols, rows });
      },
      ack(chars) {
        post({ kind: "ack", launch, chars });
      },
      kill() {
        if (!posted && !over) fail();
        if (over && !killing) return Promise.resolve();
        if (!killing) post({ kind: "kill", launch });
        killing = true;
        return killed.promise;
      },
      onData(listener) {
        data = listener;
      },
      onExit(listener) {
        exit = listener;
      },
      onLost(listener) {
        lost = listener;
      },
    },
    send() {
      posted = true;
      postedAt = Date.now();
      host.child.post(request);
    },
    hear(news) {
      if (news.kind === "killed") {
        killed.resolve(undefined);
        killing = false;
        if (over) host.terminals.delete(launch);
      } else if (over) {
        return;
      } else if (news.kind === "started") {
        if (answered) return;
        pid = news.pid;
        noted = news.before;
        keepTimes(news.after);
        answered = true;
        started.resolve(true);
      } else if (news.kind === "pid") {
        if (!answered || pid !== 0) return;
        pid = news.pid;
        if (before !== null) keepTimes(news.after);
      } else if (news.kind === "data") {
        data(news.data);
      } else if (news.kind === "exit") {
        finish();
        exit(news.exitCode, news.signal ?? undefined);
      } else if (news.kind === "failed") {
        fail();
      } else {
        before = null;
        after = null;
        lose();
      }
    },
    lose,
  };
}

export function createTerminals(fork: () => TerminalChild): Terminals {
  let current: Host | undefined;

  const lose = (host: Host) => {
    if (host.over) return;
    host.over = true;
    if (current === host) current = undefined;
    for (const entry of [...host.terminals.values()]) entry.lose();
    host.terminals.clear();
  };

  const connect = (): Host => {
    const child = fork();
    const host: Host = { child, terminals: new Map(), pid: 0, ready: false, over: false };
    child.onMessage((message) => {
      const parsed = terminalNews.safeParse(message);
      if (host.over || !parsed.success) return;
      const news = parsed.data;
      if (news.kind !== "ready") {
        host.terminals.get(news.launch)?.hear(news);
        return;
      }
      if (host.ready || child.pid === 0) return;
      host.ready = true;
      host.pid = child.pid;
      for (const entry of host.terminals.values()) entry.send();
    });
    child.onExit(() => {
      lose(host);
    });
    return host;
  };

  return {
    start(options) {
      const { data: request } = terminalRequest.safeParse({
        ...options,
        kind: "start",
        launch: randomUUID(),
        env: { ...options.env },
      });
      if (request?.kind !== "start") throw new Error("That start doesn't fit its limits.");
      const host = (current ??= connect());
      const entry = createEntry(host, request);
      host.terminals.set(entry.terminal.launch, entry);
      if (host.ready && host.child.pid !== 0) entry.send();
      return entry.terminal;
    },
    end() {
      const host = current;
      current = undefined;
      if (host === undefined) return;
      host.over = true;
      host.child.kill();
    },
  };
}
