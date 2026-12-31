import type { WebCode } from "../cloud/web-calls.ts";
import { asksForLogin } from "../cloud/vercel-login.ts";
import { webHeader } from "../cloud/web-calls.ts";
import { boundedText } from "./bounded-text.ts";

const bodyBytes = 112 * 1024;
const loginMs = 10_000;
const provenMs = 10_000;
const proven = new Map<string, number>();
const jsonType = /^application\/json(?:; ?charset=utf-8)?$/i;

export class WebRefusal extends Error {
  readonly status: number;
  readonly code: WebCode;
  readonly waitMs: number | null;
  constructor(status: number, code: WebCode, message: string, waitMs: number | null = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.waitMs = waitMs;
  }
}

function isOwnPage({ headers }: Request): boolean {
  const host = headers.get("host");
  const site = headers.get("sec-fetch-site");
  return (
    host !== null &&
    URL.parse(`https://${host}`)?.host === host &&
    headers.get("origin") === `https://${host}` &&
    (site === null || site === "same-origin") &&
    headers.get(webHeader) === "1"
  );
}

export async function guardedBody(request: Request): Promise<unknown> {
  if (request.method !== "POST") {
    throw new WebRefusal(405, "refused", "Satellite answers only POST here.");
  }
  if (!isOwnPage(request)) {
    throw new WebRefusal(403, "refused", "Satellite answers only its own page.");
  }
  if (!jsonType.test(request.headers.get("content-type") ?? "")) {
    throw new WebRefusal(415, "invalid-request", "Satellite reads only JSON here.");
  }
  const text = await boundedText(request.body, bodyBytes);
  if (text === undefined) {
    throw new WebRefusal(413, "invalid-request", "That request is larger than Satellite reads.");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new WebRefusal(400, "invalid-request", "That request isn't JSON.");
  }
}

export async function behindLogin({ headers }: Request, isFresh = false): Promise<void> {
  const host = headers.get("host") ?? "";
  if (!isFresh && Date.now() < (proven.get(host) ?? 0)) return;
  proven.clear();
  const asks = await asksForLogin(host, loginMs).catch(() => undefined);
  if (asks === undefined) {
    throw new WebRefusal(
      502,
      "failed",
      "Satellite couldn't check your Vercel login in front of this page just now, so it did nothing.",
    );
  }
  if (!asks) {
    throw new WebRefusal(
      503,
      "refused",
      "Satellite couldn't see your Vercel login in front of this page, so it stopped. Try again, and if it stays, check Deployment Protection on vercel.com.",
    );
  }
  proven.set(host, Date.now() + provenMs);
}
