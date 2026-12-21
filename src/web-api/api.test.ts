import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { POST } from "./api.ts";

vi.mock("node:timers/promises", () => ({ setTimeout: () => Promise.resolve() }));

const id = "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11";
const host = "satellite-cloud-acme.vercel.app";
const claims = Buffer.from(JSON.stringify({ project_id: "prj_1", owner_id: "team_1" }));
const token = `head.${claims.toString("base64url")}.c2lnbmF0dXJl`;
const pass = { url: "wss://abc.vercel.run/", token: "p".repeat(32) };
const report = {
  ...{ version: "1", stamp: "a".repeat(64), at: 1, activeAt: 1, step: "ready", setup: "none" },
  ...{ setupCommand: "", variables: [] },
  ...{ github: null, problem: null, workspaces: [], agents: [], sessions: [] },
  unpushed: { names: ["fix/login"], more: 0 },
};
const session = {
  ...{ id, program: "claude", agent: "claude", workspace: "main", title: "", failure: null },
  ...{ reported: true, since: 1, activeAt: 1, createdAt: 1, places: [] },
};
const on = { copy: id, state: "on", session: "ses_1", madeAt: 1 };
const asleep = { ...on, state: "asleep" };
const sandbox = (kind: string, name: string, status: string) => ({
  ...{ name: `satellite-${name}`, status, currentSessionId: "ses_1", createdAt: 1 },
  ...{ networkPolicy: { mode: "deny-all" }, currentSnapshotId: `snap_${name}` },
  tags: { satellite: kind, settings: "claude 30m expire listed", unpushed: "fix/old" },
});
const page = {
  host,
  origin: `https://${host}`,
  "sec-fetch-site": "same-origin",
  "x-satellite": "1",
  "content-type": "application/json",
  "x-vercel-oidc-token": token,
};
const said = z.object({
  ok: z.boolean(),
  value: z.unknown().optional(),
  error: z.object({ code: z.string(), message: z.string() }).optional(),
});

function vercel({
  status = "running",
  prints = JSON.stringify(report),
  fails = "",
  failsAfter = "",
  code = 500,
  url = pass.url,
  listed = true,
  login = "https://vercel.com/sso-api?url=x",
} = {}) {
  const sent: string[] = [];
  const notes: unknown[] = [];
  let left = listed;
  const answer = (path: string) => {
    if (path === "/") {
      const copies = [
        ...(left ? [sandbox("project", id, status)] : []),
        sandbox("deck", "deck", status),
        sandbox("base", "base", "running"),
      ];
      return { sandboxes: copies, pagination: { next: null } };
    }
    if (path.endsWith("/interactive")) return { ...pass, url };
    if (path.startsWith("/snapshots/")) {
      const isRemoved = sent.some((one) => one.startsWith("DELETE"));
      return { snapshot: { status: isRemoved ? "deleted" : "created" } };
    }
    return { sandbox: sandbox("project", id, "running") };
  };
  vi.stubGlobal("fetch", (address: URL, init: { method: string; body?: string }) => {
    if (address.host !== "api.vercel.com") {
      const headers = { location: login };
      if (login === "down") return Promise.reject(new Error("no answer"));
      return Promise.resolve(new Response(null, login === "" ? {} : { status: 302, headers }));
    }
    const path = address.pathname.replace("/v2/sandboxes", "") || "/";
    const request = `${init.method} ${path}${address.searchParams.has("resume") ? " resume" : ""}`;
    const breaks =
      (fails !== "" && request.startsWith(fails)) ||
      (failsAfter !== "" && sent.some((one) => one.startsWith(failsAfter)));
    sent.push(request);
    if (breaks) {
      const error = { message: `acme-team ${token}` };
      return Promise.resolve(Response.json({ error }, { status: code }));
    }
    if (init.method === "DELETE") left = false;
    if (init.method === "PATCH") notes.push(JSON.parse(init.body ?? ""));
    const lines = [{ stream: "stdout", data: prints }, { command: { exitCode: 0 } }];
    return Promise.resolve(
      path.endsWith("/cmd")
        ? new Response(lines.map((line) => JSON.stringify(line)).join("\n"))
        : Response.json(answer(path)),
    );
  });
  return { sent, notes };
}

async function call(body: unknown, changed: Record<string, string | null> = {}, method = "POST") {
  const headers = new Headers(page);
  for (const [name, value] of Object.entries(changed)) {
    if (value === null) headers.delete(name);
    else headers.set(name, value);
  }
  const text = typeof body === "string" ? body : JSON.stringify(body);
  const answer = await POST(
    new Request(`https://${host}/api`, {
      method,
      headers,
      ...(method === "GET" ? {} : { body: text }),
    }),
  );
  expect(answer.headers.get("cache-control")).toBe("no-store");
  const whole = await answer.text();
  expect(whole).not.toMatch(/acme-team|c2lnbmF0dXJl/);
  return { status: answer.status, ...said.parse(JSON.parse(whole)) };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the web app's function", () => {
  it("stops before it reaches Vercel when its own address asks strangers for no login", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    const odd = ["guarded.app/.open.app", "guarded.app?.open.app", "guarded.app#x", "@guarded.app"];
    for (const at of odd) {
      const { sent } = vercel();
      expect((await call({ call: "list" }, { host: at, origin: `https://${at}` })).status).toBe(
        403,
      );
      expect(sent).toEqual([]);
    }
    for (const [n, login] of ["", "https://evil.example/sso-api", "down"].entries()) {
      const { sent } = vercel({ login });
      const open = `open-${String(n)}.vercel.app`;
      const answer = await call({ call: "list" }, { host: open, origin: `https://${open}` });
      expect([answer.status, answer.error?.code]).toEqual([503, "refused"]);
      expect(sent).toEqual([]);
    }
  });

  it("refuses anything but its own page's request before it reaches Vercel", async () => {
    const { sent } = vercel();
    const list = { call: "list" };
    expect((await call(list, {}, "GET")).status).toBe(405);
    expect((await call(list, {}, "PUT")).status).toBe(405);
    for (const [name, value] of [
      ["origin", null],
      ["origin", "null"],
      ["origin", "https://evil.example"],
      ["origin", `http://${host}`],
      ["origin", `https://${host}.evil.example`],
      ["host", null],
      ["sec-fetch-site", "cross-site"],
      ["sec-fetch-site", "same-site"],
      ["x-satellite", null],
    ] as const) {
      expect((await call(list, { [name]: value })).status).toBe(403);
    }
    expect((await call(list, { "content-type": "text/plain" })).status).toBe(415);
    expect((await call({ ...list, pad: "x".repeat(40_000) })).status).toBe(413);
    for (const body of [
      "{",
      { call: "list", extra: 1 },
      { call: "open" },
      { call: "pass", copy: "base" },
      { call: "wake", ...asleep, copy: "../base" },
      { call: "stop", copy: id },
      { call: "remove", ...on },
      { call: "remove", ...on, unpushed: "x".repeat(201) },
      { call: "ask", copy: id, channel: "projects.list", request: {} },
      { call: "ask", copy: id, channel: "files.read", request: { path: "a" } },
    ]) {
      expect((await call(body)).status).toBe(400);
    }
    expect(sent).toEqual([]);
  });

  it("lists the copies and the Deck's, never the base", async () => {
    vercel();
    const { value } = await call({ call: "list" });
    expect(value).toMatchObject([{ kind: "project" }, { kind: "deck" }]);
    expect(value).toHaveLength(2);
  });

  it("never wakes a sleeping copy for anything but Wake, which notes its work first", async () => {
    const { sent, notes } = vercel({ status: "stopped" });
    for (const body of [
      { call: "list" },
      { call: "report", copy: id, since: null },
      { call: "ask", copy: id, channel: "processes.list", request: {} },
      { call: "key", copy: id, id, name: "AnswerKey", since: 1 },
      { call: "close", copy: id, id },
      { call: "pass", copy: id },
      { call: "stop", ...asleep },
      { call: "wake", ...on },
      { call: "wake", ...asleep, session: "ses_0" },
    ]) {
      await call(body);
    }
    expect(new Set(sent)).toEqual(new Set(["GET /"]));
    expect((await call({ call: "wake", ...asleep })).status).toBe(200);
    expect(sent.slice(-2)).toEqual([`PATCH /satellite-${id}`, `GET /satellite-${id} resume`]);
    expect(notes).toMatchObject([{ tags: { unpushed: "? fix/old" } }]);
  });

  it("stops a copy only once its unpushed work is noted", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    const stop = { call: "stop", ...on };
    const { sent, notes } = vercel();
    expect((await call(stop)).status).toBe(200);
    const patch = `PATCH /satellite-${id}`;
    expect(sent.filter((one) => one === patch || one.endsWith("/stop"))).toEqual([
      patch,
      "POST /sessions/ses_1/stop",
      patch,
    ]);
    const noted = (unpushed: string) => ({ tags: { unpushed } });
    expect(notes).toMatchObject([noted("? fix/login"), noted("fix/login")]);

    const busy = { ...session, state: "running", status: "working" };
    const working = vercel({ prints: JSON.stringify({ ...report, sessions: [busy] }) });
    expect((await call(stop)).status).toBe(200);
    expect(working.notes).toMatchObject([noted("? fix/login")]);

    const unread = vercel({ prints: "nonsense" });
    expect((await call(stop)).status).toBe(200);
    expect(unread.notes).toMatchObject([noted("? fix/old")]);

    const ended = vercel({ fails: "POST /sessions/ses_1/stop", code: 410 });
    expect((await call(stop)).status).toBe(200);
    expect(ended.notes).toMatchObject([noted("? fix/login")]);

    const slept = vercel({ fails: "POST /sessions/ses_1/cmd", code: 410 });
    expect((await call(stop)).error?.code).toBe("changed");
    expect(slept.sent.at(-1)).toBe("POST /sessions/ses_1/cmd");

    const unnoted = vercel({ fails: "PATCH" });
    expect((await call(stop)).status).toBe(502);
    expect(unnoted.sent.at(-1)).toBe(`PATCH /satellite-${id}`);
  });

  it("removes a copy only with the unpushed work its question named", async () => {
    const remove = { call: "remove", ...on };
    const { sent } = vercel();
    expect((await call({ ...remove, unpushed: "fix/old" })).error?.code).toBe("changed");
    const other = { ...remove, unpushed: "fix/login", madeAt: 2 };
    expect((await call(other)).error?.code).toBe("changed");
    expect(sent).not.toContain(`DELETE /satellite-${id}`);
    expect((await call({ ...remove, unpushed: "fix/login" })).status).toBe(200);
    expect(sent.slice(-3)).toEqual([
      `DELETE /satellite-${id}`,
      "GET /",
      `GET /snapshots/snap_${id}`,
    ]);

    const sleeping = vercel({ status: "stopped" });
    const asked = { call: "remove", ...asleep };
    expect((await call({ ...asked, unpushed: "" })).error?.code).toBe("changed");
    expect((await call({ ...asked, unpushed: "fix/old" })).status).toBe(200);
    expect(sleeping.sent.some((one) => one.endsWith("/cmd"))).toBe(false);

    vercel({ prints: "nonsense" });
    expect((await call({ ...remove, unpushed: "fix/old" })).error?.code).toBe("changed");
    expect((await call({ ...remove, unpushed: "? fix/old" })).status).toBe(200);
  });

  it("never says a copy is gone while a read that would confirm it fails", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    for (const code of [404, 500]) {
      const { sent } = vercel({ failsAfter: "DELETE", code });
      const removed = await call({ call: "remove", ...on, unpushed: "fix/login" });
      expect(removed.error?.code).toBe("unconfirmed");
      expect(sent.length).toBeGreaterThan(10);
    }
    const again = { call: "remove", ...on, unpushed: "fix/login" };
    for (const state of [{ listed: false }, { fails: "DELETE", code: 404 }]) {
      vercel(state);
      const { error } = await call(again);
      expect(error?.code).toBe("unconfirmed");
      expect(error?.message).toContain("no longer in the list");
    }
  });

  it("calls a copy missing only when Vercel misses that copy, not the project", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    vercel({ fails: "GET /", code: 404 });
    expect((await call({ call: "pass", copy: id })).error?.code).toBe("failed");
    vercel({ fails: "POST /sessions", code: 404 });
    expect((await call({ call: "pass", copy: id })).error?.code).toBe("not-found");
  });

  it("keeps the token and Vercel's own words out of answers and logs", async () => {
    const logged = vi.spyOn(console, "error").mockReturnValue();
    for (const code of [401, 403, 404, 410, 429, 500]) {
      vercel({ fails: "GET /", code });
      expect((await call({ call: "list" })).ok).toBe(false);
    }
    const { sent } = vercel();
    expect((await call({ call: "list" }, { "x-vercel-oidc-token": null })).status).toBe(502);
    vi.stubEnv("VERCEL_PROJECT_ID", "prj_2");
    expect((await call({ call: "list" })).status).toBe(502);
    expect(sent).toEqual([]);
    vi.stubEnv("VERCEL_PROJECT_ID", "prj_1");
    expect((await call({ call: "list" })).status).toBe(200);
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/acme-team|c2lnbmF0dXJl/);
  });

  it("passes on only what the bridge's own shapes allow from a copy", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    const ask = { call: "ask", copy: id, channel: "processes.list", request: {} };
    for (const prints of ["nonsense", '{"ok":true,"value":{"hostile":1}}', '{"ok":false}']) {
      vercel({ prints });
      expect(await call(ask)).toMatchObject({ status: 502, error: { code: "failed" } });
    }
    const error = { code: "asleep", message: "Wait\u202e" };
    vercel({ prints: JSON.stringify({ ok: false, error }) });
    expect((await call(ask)).error).toEqual({ code: "copy-refused", message: "Wait[U+202E]" });
  });

  it("hands out a pass only for the run that is on and only to Vercel's own host", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    const { sent } = vercel();
    expect((await call({ call: "pass", copy: "deck" })).value).toEqual(pass);
    expect(sent.at(-1)).toBe("POST /sessions/ses_1/interactive");
    for (const url of [
      "ws://abc.vercel.run/",
      "wss://abc.vercel.run.evil.example/",
      "wss://abc.vercel.run@evil.example/",
      "wss://evil.example/.vercel.run/",
    ]) {
      vercel({ url });
      expect(await call({ call: "pass", copy: "deck" })).toMatchObject({ status: 502, ok: false });
    }
  });
});
