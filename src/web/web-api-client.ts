import { z } from "zod";
import {
  webAnswer,
  webCopy,
  webHeader,
  type WebAnswer,
  type WebCall,
  type WebCode,
} from "../cloud/web-calls.ts";

export type WebProblem =
  | { readonly kind: "login" }
  | { readonly kind: "closed"; readonly message: string }
  | { readonly kind: "limit"; readonly waitMs: number }
  | { readonly kind: "refused"; readonly code: WebCode; readonly message: string }
  | { readonly kind: "failed"; readonly message: string };
export type WebReply<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly problem: WebProblem };
interface Heard {
  readonly type: ResponseType;
  readonly status: number;
  readonly retryAfter: string | null;
  readonly text: string;
}

const pauseMs = 60_000;
const longestPauseMs = 10 * pauseMs;
const listMs = 60_000;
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
  return failed("Satellite couldn't read that answer. Reload the page.");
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
    const retryAfter = headers.get("retry-after");
    return replyOf({ type, status, retryAfter, text: await answer.text() }, value);
  } catch {
    return failed("Satellite couldn't reach Vercel. Check your connection.");
  }
}

export function listCopies(signal: AbortSignal): Promise<WebReply<z.output<typeof listed>>> {
  const limited = AbortSignal.any([signal, AbortSignal.timeout(listMs)]);
  return callWeb({ call: "list" }, listed, limited);
}
