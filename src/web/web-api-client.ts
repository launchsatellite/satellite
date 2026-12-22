import { z } from "zod";
import { copyReport, reportWaitMs, type CopyReport } from "../cloud/kit-calls.ts";
import { terminalPass, type TerminalPass } from "../cloud/terminal-pass.ts";
import {
  webAnswer,
  webBase,
  webCopy,
  webHeader,
  webVersionHeader,
  type WebAnswer,
  type WebBase,
  type WebCall,
  type WebCode,
  type WebCopy,
} from "../cloud/web-calls.ts";
import { hearVersion } from "./web-version.ts";

export type WebProblem =
  | { readonly kind: "login" }
  | { readonly kind: "closed"; readonly message: string }
  | { readonly kind: "limit"; readonly waitMs: number }
  | { readonly kind: "refused"; readonly code: WebCode; readonly message: string }
  | { readonly kind: "failed"; readonly message: string };
export type WebReply<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly problem: WebProblem };
export type WebActCall = Extract<
  WebCall,
  {
    call:
      "stop" | "wake" | "restart" | "resize" | "retry" | "remove" | "tune" | "setup" | "variables";
  }
>;
export type WebAddCall = Extract<WebCall, { call: "add" | "add-deck" }>;
export type WebTellCall = Extract<WebCall, { call: "key" | "close" }>;
export type WebAskCall = Extract<WebCall, { call: "ask" }>;
export interface WebApi {
  readonly list: (signal: AbortSignal) => Promise<WebReply<readonly WebCopy[]>>;
  readonly report: (
    copy: string,
    session: string,
    since: string | null,
    signal: AbortSignal,
  ) => Promise<WebReply<CopyReport>>;
  readonly base: (signal: AbortSignal) => Promise<WebReply<WebBase>>;
  readonly act: (asked: WebActCall) => Promise<WebReply<null>>;
  readonly add: (asked: WebAddCall) => Promise<WebReply<WebCopy>>;
  readonly pass: (
    copy: string,
    session: string,
    signal: AbortSignal,
  ) => Promise<WebReply<TerminalPass>>;
  readonly tell: (asked: WebTellCall) => Promise<WebReply<null>>;
  readonly ask: <T>(
    asked: WebAskCall,
    value: z.ZodType<T>,
    signal?: AbortSignal,
  ) => Promise<WebReply<T>>;
}
interface Heard {
  readonly type: ResponseType;
  readonly status: number;
  readonly retryAfter: string | null;
  readonly text: string;
}

const pauseMs = 60_000;
const longestPauseMs = 10 * pauseMs;
const readMs = 50_000;
const askMs = 70_000;
const actMs = 310_000;
const copiesLimit = 1000;
const listed = z.array(webCopy).max(copiesLimit);

function failed(message: string): WebReply<never> {
  return { ok: false, problem: { kind: "failed", message } };
}

function pauseOf(retryAfter: string | null): number {
  if (retryAfter === null || !/^\d{1,6}$/.test(retryAfter)) return pauseMs;
  return Math.min(Math.max(Number(retryAfter) * 1000, 1000), longestPauseMs);
}

function ourAnswer<T>(text: string, value: z.ZodType<T>): WebAnswer<T> | undefined {
  try {
    return webAnswer(value).safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
}

export function replyOf<T>(
  { type, status, retryAfter, text }: Heard,
  value: z.ZodType<T>,
): WebReply<T> {
  if (type === "opaqueredirect") return { ok: false, problem: { kind: "login" } };
  if (status === 429) return { ok: false, problem: { kind: "limit", waitMs: pauseOf(retryAfter) } };
  const answer = ourAnswer(text, value);
  if (answer?.ok === true && status === 200) return answer;
  if (answer?.ok === false) {
    const { code, message } = answer.error;
    if (status === 503 && code === "refused") {
      return { ok: false, problem: { kind: "closed", message } };
    }
    return { ok: false, problem: { kind: "refused", code, message } };
  }
  if (status === 401 || status === 403) return { ok: false, problem: { kind: "login" } };
  if (status === 413 || status >= 500) return failed("Vercel couldn't answer that just now.");
  return failed("Satellite couldn't read that answer.");
}

function within(signal: AbortSignal, ms: number): AbortSignal {
  return AbortSignal.any([signal, AbortSignal.timeout(ms)]);
}

async function callWeb<T>(
  asked: WebCall,
  value: z.ZodType<T>,
  signal: AbortSignal,
): Promise<WebReply<T>> {
  try {
    const answer = await fetch("/api", {
      method: "POST",
      headers: { "content-type": "application/json", [webHeader]: "1" },
      body: JSON.stringify(asked),
      cache: "no-store",
      redirect: "manual",
      signal,
    });
    const { type, status, headers } = answer;
    hearVersion(headers.get(webVersionHeader));
    const retryAfter = headers.get("retry-after");
    return replyOf({ type, status, retryAfter, text: await answer.text() }, value);
  } catch {
    return failed("Satellite couldn't reach Vercel. Check your connection.");
  }
}

export const webApi: WebApi = {
  list: (signal: AbortSignal) => callWeb({ call: "list" }, listed, within(signal, readMs)),
  report: (copy, session, since, signal) =>
    callWeb(
      { call: "report", copy, session, since },
      copyReport,
      within(signal, since === null ? readMs : readMs + reportWaitMs),
    ),
  base: (signal: AbortSignal) => callWeb({ call: "base" }, webBase, within(signal, readMs)),
  act: (asked: WebActCall) => callWeb(asked, z.null(), AbortSignal.timeout(actMs)),
  add: (asked) => callWeb(asked, webCopy, AbortSignal.timeout(actMs)),
  pass: (copy, session, signal) =>
    callWeb({ call: "pass", copy, session }, terminalPass, within(signal, readMs)),
  tell: (asked) => callWeb(asked, z.null(), AbortSignal.timeout(readMs)),
  ask: (asked, value, signal) => {
    const late = AbortSignal.timeout(askMs);
    return callWeb(asked, value, signal === undefined ? late : AbortSignal.any([signal, late]));
  },
};
