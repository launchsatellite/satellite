import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { listCopies, replyOf } from "./web-api-client.ts";

const heard = (status: number, text: string, more = {}) =>
  replyOf({ type: "basic", status, retryAfter: null, text, ...more }, z.string());
const refusal = (code: string, message = "No.") =>
  JSON.stringify({ ok: false, error: { code, message } });
const copy = {
  ...{ kind: "project", id: "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11", repository: "acme/shop" },
  ...{ agent: "claude", quiet: "30m", keep: false, unpushed: "", state: "on", session: "ses_1" },
  ...{ size: 2, region: "iad1", network: { kind: "listed", hosts: [] }, confined: true },
  ...{ changedAt: 1, madeAt: 1, limitMs: 1, deletedAt: null },
};

function answers(value: unknown) {
  const sent = vi.fn<(address: string, init: RequestInit) => Promise<Response>>(() =>
    Promise.resolve(Response.json({ ok: true, value })),
  );
  vi.stubGlobal("fetch", sent);
  return sent;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("replyOf", () => {
  it("tells an ended login from a refusal of Satellite's own", () => {
    const login = { ok: false, problem: { kind: "login" } };
    expect(heard(0, "", { type: "opaqueredirect" })).toEqual(login);
    expect(heard(401, "<html>Sign in</html>")).toEqual(login);
    expect(heard(403, "<html>Sign in</html>")).toEqual(login);
    expect(heard(403, refusal("refused"))).toEqual({
      ok: false,
      problem: { kind: "refused", code: "refused", message: "No." },
    });
  });

  it("closes on the function's own 503 and only retries one from elsewhere", () => {
    expect(heard(503, refusal("refused", "Turned off."))).toEqual({
      ok: false,
      problem: { kind: "closed", message: "Turned off." },
    });
    expect(heard(503, "upstream")).toMatchObject({ problem: { kind: "failed" } });
  });

  it("keeps a pause within a second and ten minutes whatever the header says", () => {
    const pauses = ["5", "0", "999999", "-1", "soon", null].map((retryAfter) =>
      heard(429, refusal("limit"), { retryAfter }),
    );
    expect(pauses).toEqual(
      [5000, 1000, 600_000, 60_000, 60_000, 60_000].map((waitMs) => ({
        ok: false,
        problem: { kind: "limit", waitMs },
      })),
    );
  });

  it("takes no value that isn't a whole answer of the asked shape", () => {
    expect(heard(200, '{"ok":true,"value":"yes"}')).toEqual({ ok: true, value: "yes" });
    for (const text of [
      "<html></html>",
      '{"ok":true,"value":1}',
      '{"ok":true,"value":"yes","more":1}',
      refusal("made-up"),
      refusal("failed", "x".repeat(1001)),
    ]) {
      expect(heard(200, text), text.slice(0, 60)).toMatchObject({ problem: { kind: "failed" } });
    }
    expect(heard(500, '{"ok":true,"value":"yes"}')).toMatchObject({ ok: false });
  });
});

describe("listCopies", () => {
  it("asks as the function expects and follows no redirect", async () => {
    const sent = answers([copy]);
    const reply = await listCopies(new AbortController().signal);
    expect(reply).toEqual({ ok: true, value: [copy] });
    expect(sent.mock.calls[0]?.[0]).toBe("/api");
    expect(sent.mock.calls[0]?.[1]).toMatchObject({
      method: "POST",
      redirect: "manual",
      cache: "no-store",
      headers: { "content-type": "application/json", "x-satellite": "1" },
      body: '{"call":"list"}',
    });
  });

  it("refuses a list with the base sandbox, a hostile repository or an extra field", async () => {
    for (const changed of [
      { kind: "base" },
      { repository: "acme/<img src=x>" },
      { id: "../x" },
      { more: 1 },
    ]) {
      answers([{ ...copy, ...changed }]);
      const reply = await listCopies(new AbortController().signal);
      expect(reply, JSON.stringify(changed)).toMatchObject({ problem: { kind: "failed" } });
    }
  });
});
