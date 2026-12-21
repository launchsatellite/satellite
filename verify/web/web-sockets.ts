import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Page, WebSocketRoute } from "playwright-core";
import { z } from "zod";
import { copyHome, kitCalls, kitPath } from "../../src/cloud/kit-calls.ts";
import { appendStandInEvent } from "../stand-ins/stand-in-log.ts";
import { openSession, putToSleep } from "../stand-ins/vercel-sandboxes.ts";

const sockets = /^wss:\/\/satellite-[a-z0-9-]+\.vercel\.run\//;
const signIn =
  "! First copy your one-time code: 4F2A-9C1E\r\nOpen this URL to continue in your web browser: https://github.com/login/device\r\n";
const size = { cols: z.int().min(1), rows: z.int().min(1) };
const startFrame = z.strictObject({
  ...{
    type: z.literal("start"),
    command: z.literal("node"),
    env: z.tuple([z.literal("TERM=xterm-256color")]),
  },
  ...{ args: z.tuple([z.literal(kitPath), z.literal("open"), z.string()]) },
  ...{ cwd: z.literal(copyHome), ...size },
});
const resizeFrame = z.strictObject({ type: z.literal("resize"), ...size });

function answer(socket: WebSocketRoute, home: string, log: string): void {
  const sandbox = new URL(socket.url()).hostname.split(".")[0] ?? "";
  const folder = join(home, "vercel");
  let isStarted = false;
  const say = (text: string) => {
    socket.send(Buffer.from(text));
  };
  const took = (name: string): boolean => {
    const mark = join(home, name);
    if (!existsSync(mark)) return false;
    rmSync(mark);
    return true;
  };
  const watch = setInterval(() => {
    const sleeps = took("copy-sleeps");
    if (sleeps) putToSleep(folder, sandbox);
    if (took("copy-cut") || sleeps) end();
  }, 100).unref();
  const end = () => {
    clearInterval(watch);
    void socket.close();
  };
  socket.onClose(() => {
    clearInterval(watch);
  });
  socket.onMessage((message) => {
    if (typeof message !== "string") {
      const data = message.toString();
      appendStandInEvent({ type: "input", data }, log);
      if (data === "\u0004") {
        socket.send(JSON.stringify({ type: "exit", code: 0 }));
        end();
      } else say(data.replaceAll("\r", "\r\n> "));
      return;
    }
    const frame: unknown = JSON.parse(message);
    if (isStarted) {
      const { cols, rows } = resizeFrame.parse(frame);
      appendStandInEvent({ type: "resize", pid: 0, cols, rows }, log);
      return;
    }
    isStarted = true;
    const { args, cols, rows } = startFrame.parse(frame);
    const { program } = kitCalls.open.parse(JSON.parse(args[2]));
    const start = { type: "start", tool: "vercel", pid: 0 } as const;
    appendStandInEvent({ ...start, args: ["socket", sandbox, ...args.slice(1)] }, log);
    if (program === "github") {
      say(signIn);
      return;
    }
    if (!openSession(folder, sandbox, args[2])) {
      say("That session was closed, so Satellite didn't start it again.\r\n");
      socket.send(JSON.stringify({ type: "exit", code: 1 }));
      end();
      return;
    }
    say(`Agent in the cloud copy at ${String(cols)} by ${String(rows)}\r\n> `);
  });
}

export async function answerTerminals(page: Page, home: string, log: string): Promise<void> {
  await page.routeWebSocket(sockets, (socket) => {
    answer(socket, home, log);
  });
}
