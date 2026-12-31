import { z } from "zod";
import { copyHome, kitArguments, kitPath, type KitCall } from "../cloud/kit-calls.ts";
import type { TerminalPass } from "../cloud/terminal-pass.ts";
import {
  bridgeEvents,
  bridgeLimits,
  type BridgeEventName,
  type BridgeEventPayload,
  type BridgeRequest,
  type BridgeResponse,
  type BridgeResult,
  type SessionEnding,
} from "../shared/bridge-contract.ts";
import { keyHeard } from "../shared/heard-keys.ts";
import { textChunks } from "../shared/text-chunks.ts";
import type { CopyFollower, RunningCopy } from "./copy-follower.ts";
import type { WebApi, WebReply } from "./web-api-client.ts";

export type Emit = <E extends BridgeEventName>(event: E, payload: BridgeEventPayload<E>) => void;
export type WebSocketLike = Pick<WebSocket, "binaryType" | "send" | "close" | "addEventListener">;
type Outcome = "open" | "busy" | "asleep" | "changed" | "login" | "failed";
interface Terminal {
  readonly id: string;
  readonly place: string;
  readonly isClaude: boolean;
  readonly isSignIn: boolean;
  readonly firstArgs: readonly string[];
  readonly args: readonly string[];
  readonly closed: AbortController;
  cols: number;
  rows: number;
  session: string | null;
  socket: WebSocketLike | null;
  isOpen: boolean;
  hasStarted: boolean;
  isDialing: boolean;
  openedAt: number;
  tries: number;
  waits: ReturnType<typeof setTimeout> | undefined;
  unread: number;
  isTelling: boolean;
}

const openMs = 10_000;
const redialMs = [1000, 3000, 10_000];
const busyMs = 1000;
const steadyMs = 30_000;
const hiddenMs = 5 * 60_000;
const unreadChars = 8 * 1024 * 1024;
const controlChars = 1024;
const exitFrame = z.object({
  type: z.literal("exit"),
  code: bridgeEvents["terminal.exit"].shape.exitCode,
});
const sentences: Readonly<Record<Exclude<Outcome, "open">, string>> = {
  busy: "Satellite is still working on that copy. Try again in a moment.",
  asleep: "That copy is asleep. Wake it first.",
  changed: "That copy restarted meanwhile. Try again in a moment.",
  login: "Your Vercel login ended. Sign in again.",
  failed: "That terminal couldn't open. Nothing in the copy changed. Try it again.",
};

function refused(code: "refused" | "limit", message: string): BridgeResult<never> {
  return { ok: false, error: { code, message } };
}

function addressOf({ url, token }: TerminalPass): string {
  const address = new URL(url);
  address.searchParams.set("token", token);
  return address.href;
}

function exitOf(text: string): number | undefined {
  if (text.length > controlChars) return undefined;
  try {
    return exitFrame.safeParse(JSON.parse(text)).data?.code;
  } catch {
    return undefined;
  }
}

function refusalOf(reply: WebReply<unknown>): Exclude<Outcome, "open"> {
  if (reply.ok || reply.problem.kind === "failed" || reply.problem.kind === "limit") {
    return "failed";
  }
  if (reply.problem.kind !== "refused") return "login";
  const { code } = reply.problem;
  if (code === "changed") return code;
  return code === "asleep" || code === "not-found" ? "asleep" : "failed";
}

type KitRequest = Exclude<BridgeRequest<"terminal.start">, { program: "sign-in" | "cloud-base" }>;

function openedBy(
  request: KitRequest,
  listedIn: (place: string) => RunningCopy["sessions"] | undefined,
): Pick<Terminal, "place" | "isSignIn" | "firstArgs" | "args"> {
  const argsOf = (call: KitCall<"open">) => [kitPath, ...kitArguments("open", call)];
  if (request.program === "cloud-github") {
    const { copy: id } = request;
    const call = { id, program: "github", agent: null, workspace: "main" } as const;
    const fresh = { ...call, command: null, firstMessage: null };
    return {
      ...{ place: id, isSignIn: true, firstArgs: argsOf(fresh) },
      args: argsOf({ ...fresh, attach: true }),
    };
  }
  const { id, program, workspace } = request;
  const call = {
    ...{ id, program, command: null, workspace: workspace.workspace, firstMessage: null },
    agent: program === "custom" ? request.agent : program === "shell" ? null : program,
  };
  const listed = listedIn(workspace.projectId)?.find((one) => one.id === id);
  const firstMessage =
    listed === undefined && "firstMessage" in request ? (request.firstMessage ?? null) : null;
  const attach = argsOf({ ...call, attach: true });
  return {
    ...{ place: workspace.projectId, isSignIn: false, args: attach },
    firstArgs: listed?.state === "running" ? attach : argsOf({ ...call, firstMessage }),
  };
}

export function createWebTerminals(
  copies: Pick<CopyFollower, "running" | "lookAgain">,
  api: Pick<WebApi, "pass" | "tell">,
  openSocket: (address: string) => WebSocketLike,
  emit: Emit,
  isDriven: boolean,
) {
  const open = new Map<string, Terminal>();
  let isShown = true;
  let pausedUntil = 0;
  let hiding: ReturnType<typeof setTimeout> | undefined;

  const isLive = (one: Terminal): boolean => open.get(one.id) === one;

  const letGo = (one: Terminal) => {
    const { socket, isOpen } = one;
    one.socket = null;
    one.isOpen = false;
    socket?.close();
    if (isOpen && isLive(one)) emit("terminal.line", { id: one.id, open: false });
  };

  const drop = (one: Terminal) => {
    open.delete(one.id);
    one.closed.abort();
    clearTimeout(one.waits);
    letGo(one);
  };

  const end = (one: Terminal, exitCode: number, ending: SessionEnding) => {
    drop(one);
    emit("terminal.exit", { id: one.id, exitCode, ending });
  };

  const hear = (one: Terminal, text: string) => {
    for (const data of textChunks(text, bridgeLimits.terminalOutputChars)) {
      one.unread += data.length;
      if (one.unread > unreadChars) {
        end(one, 1, "unexpected");
        return;
      }
      emit("terminal.data", { id: one.id, data });
    }
  };

  const connect = (one: Terminal, pass: TerminalPass): Promise<Outcome> => {
    const { promise, resolve } = Promise.withResolvers<Outcome>();
    let socket: WebSocketLike;
    try {
      socket = openSocket(addressOf(pass));
    } catch {
      return Promise.resolve("failed");
    }
    const isMine = () => one.socket === socket;
    const late = setTimeout(() => {
      if (isMine()) letGo(one);
      resolve("failed");
    }, openMs);
    const decoder = new TextDecoder();
    one.socket = socket;
    socket.binaryType = "arraybuffer";
    socket.addEventListener("open", () => {
      clearTimeout(late);
      if (!isMine()) return;
      const { hasStarted, cols, rows } = one;
      const args = hasStarted ? one.args : one.firstArgs;
      const env = ["TERM=xterm-256color"];
      const start = { type: "start", command: "node", args, env, cwd: copyHome, cols, rows };
      socket.send(JSON.stringify(start));
      Object.assign(one, { isOpen: true, hasStarted: true, openedAt: Date.now() });
      emit("terminal.line", { id: one.id, open: true });
      resolve("open");
    });
    socket.addEventListener("message", ({ data }: MessageEvent<unknown>) => {
      if (!isMine()) return;
      if (data instanceof ArrayBuffer) {
        if (data.byteLength > unreadChars) end(one, 1, "unexpected");
        else hear(one, decoder.decode(data, { stream: true }));
      } else if (typeof data === "string") {
        const code = exitOf(data);
        if (code !== undefined) end(one, code, "ended");
      }
    });
    socket.addEventListener("close", () => {
      clearTimeout(late);
      resolve("failed");
      if (!isMine()) return;
      const wasOpen = one.isOpen;
      letGo(one);
      if (!wasOpen) return;
      if (Date.now() - one.openedAt > steadyMs) one.tries = 0;
      redial(one);
    });
    return promise;
  };

  const dial = async (one: Terminal): Promise<Outcome> => {
    const copy = copies.running(one.place, one.isSignIn);
    if (copy === null) return "asleep";
    if ((one.session ?? copy.session) !== copy.session) return "asleep";
    if (copy.isBusy) return "busy";
    one.session = copy.session;
    one.isDialing = true;
    const reply = await api.pass(copy.id, copy.session, one.closed.signal);
    if (!reply.ok && reply.problem.kind === "limit") {
      pausedUntil = Math.max(pausedUntil, Date.now() + reply.problem.waitMs);
    }
    const outcome = !isLive(one) || !reply.ok ? refusalOf(reply) : await connect(one, reply.value);
    one.isDialing = false;
    if ((outcome === "asleep" || outcome === "changed") && isLive(one)) copies.lookAgain();
    return outcome;
  };

  const dialIn = (one: Terminal, ms: number) => {
    clearTimeout(one.waits);
    one.waits = setTimeout(() => void dialAgain(one), ms);
  };

  const dialAgain = async (one: Terminal) => {
    if (!isShown || !navigator.onLine || one.isDialing || one.socket !== null) return;
    const pauseMs = pausedUntil - Date.now();
    if (pauseMs > 0) {
      dialIn(one, pauseMs);
      return;
    }
    const outcome = await dial(one);
    if (!isLive(one) || outcome === "open") return;
    if (outcome === "busy") dialIn(one, busyMs);
    else if (outcome === "failed") redial(one);
    else end(one, 1, "unexpected");
  };

  const redial = (one: Terminal) => {
    clearTimeout(one.waits);
    if (!isShown || !navigator.onLine) return;
    const wait = redialMs[one.tries];
    if (wait === undefined) {
      end(one, 1, "unexpected");
      return;
    }
    one.tries += 1;
    dialIn(one, wait);
  };

  const tellKey = (one: Terminal, data: string) => {
    if (!one.isClaude || one.isTelling) return;
    const copy = copies.running(one.place);
    const session = copy?.sessions.find(({ id }) => id === one.id);
    const name = keyHeard(session?.status, data);
    if (copy === null || session === undefined || name === undefined) return;
    one.isTelling = true;
    const { id, since } = session;
    void api
      .tell({ call: "key", copy: copy.id, session: copy.session, id, name, since })
      .finally(() => {
        one.isTelling = false;
      });
  };

  return {
    start: async (
      request: BridgeRequest<"terminal.start">,
    ): Promise<BridgeResult<BridgeResponse<"terminal.start">>> => {
      if (request.program === "sign-in" || request.program === "cloud-base") {
        return refused("refused", "The web app can't do that.");
      }
      const { id, cols, rows } = request;
      if (open.has(id)) return refused("refused", "That terminal is already running.");
      if (open.size >= bridgeLimits.terminals) {
        return refused("limit", "Too many terminals are open here. Close one first.");
      }
      const one: Terminal = {
        ...{ id, cols, rows, isClaude: request.program === "claude" },
        ...openedBy(request, (place) => copies.running(place)?.sessions),
        closed: new AbortController(),
        ...{ session: null, socket: null, isOpen: false, hasStarted: false },
        ...{ isDialing: false, openedAt: 0 },
        ...{ tries: 0, waits: undefined, unread: 0, isTelling: false },
      };
      open.set(id, one);
      emit("terminal.line", { id, open: false });
      const outcome = await dial(one);
      if (isLive(one) && outcome !== "open") {
        drop(one);
        return refused("refused", sentences[outcome]);
      }
      return { ok: true, value: { windowsPty: null, driven: isDriven } };
    },
    write: ({ id, data }: BridgeRequest<"terminal.write">) => {
      const one = open.get(id);
      if (one?.isOpen !== true) return;
      tellKey(one, data);
      one.socket?.send(new TextEncoder().encode(data));
    },
    resize: ({ id, cols, rows }: BridgeRequest<"terminal.resize">) => {
      const one = open.get(id);
      if (one === undefined) return;
      Object.assign(one, { cols, rows });
      if (one.isOpen) one.socket?.send(JSON.stringify({ type: "resize", cols, rows }));
    },
    ack: ({ id, chars }: BridgeRequest<"terminal.ack">) => {
      const one = open.get(id);
      if (one !== undefined) one.unread = Math.max(0, one.unread - chars);
    },
    close: ({ id }: BridgeRequest<"terminal.close">) => {
      const one = open.get(id);
      if (one !== undefined) drop(one);
    },
    look: () => {
      for (const one of [...open.values()]) {
        if (one.session === null) continue;
        if (copies.running(one.place, one.isSignIn)?.session !== one.session)
          end(one, 1, "unexpected");
      }
    },
    seen: (visible: boolean) => {
      clearTimeout(hiding);
      isShown = visible;
      if (!visible) {
        hiding = setTimeout(() => {
          for (const one of open.values()) letGo(one);
        }, hiddenMs);
        return;
      }
      for (const one of open.values()) {
        if (one.socket !== null || one.isDialing || one.session === null) continue;
        one.tries = 0;
        void dialAgain(one);
      }
    },
  };
}
