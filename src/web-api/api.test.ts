import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { stampOf } from "../shared/cloud-choices.ts";
import { deckCopyId, deckId } from "../shared/deck.ts";
import { sizeMoved } from "../cloud/act-rules.ts";
import { deckId as deckCopy } from "../cloud/cloud-copy.ts";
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
const seenNone = await stampOf([]);
const closed = { kind: "listed", hosts: [] };
const asleep = { ...on, state: "asleep" };
const sandbox = (kind: string, name: string, status: string) => ({
  ...{ name: `satellite-${name}`, status, currentSessionId: "ses_1", createdAt: 1 },
  ...{ networkPolicy: { mode: "deny-all" }, currentSnapshotId: `snap_${name}` },
  tags: {
    ...{ satellite: kind, settings: "claude 30m expire listed", unpushed: "fix/old" },
    ...(kind === "project" ? { repository: "acme/shop" } : {}),
  },
});
const base = (status: string, agents = "claude=2.1.353") => {
  const one = sandbox("base", "base", status);
  return { ...one, region: "fra1", tags: { ...one.tags, agents } };
};
const kit = { version: "b".repeat(64), packed: "cGFja2Vk" };
const add = {
  ...{ call: "add", repository: "acme/new", agent: "claude", size: 2, quiet: "30m" },
  setup: "npm ci",
};
const patch = `PATCH /satellite-${id}`;
const wakes = `GET /satellite-${id} resume`;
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
  reason = "",
  url = pass.url,
  listed = true,
  login = "https://vercel.com/sso-api?url=x",
  bases = [base("stopped")],
  others = new Array<object>(),
  joins = new Array<object>(),
  moves = false,
  until = 0,
  hasKit = true,
  keeps = false,
  stumbles = new Array<string>(),
  prepares = true,
  refusesSize = false,
  lands = "",
  hasDeck = true,
  joinsDeck = false,
  deckNetwork = { mode: "deny-all" },
  opens = false,
  unread = "",
  waits = "",
  startsAt = 0,
  wakeLost = false,
} = {}) {
  let removals = 0;
  let vcpus = 2;
  const sent: string[] = [];
  const notes: unknown[] = [];
  const forks: { name: string; [key: string]: unknown }[] = [];
  const commands: string[][] = [];
  let left = listed;
  const due = [...stumbles];
  let deckLeft = hasDeck;
  let now = status;
  let run = "ses_1";
  let says = "";
  const runCommand = (args: string[]) => {
    commands.push(args);
    says = "";
    if (args[1] === "report" && unread !== "" && !commands.some((one) => one[1] === "prepare")) {
      says = unread;
      return 1;
    }
    if (args[0] === "-e" && args[1] === "/vercel/.satellite/kit.mjs") return hasKit ? 0 : 1;
    if (args[0] === "-e") hasKit = true;
    else if (args[1] === "prepare") return prepares ? 0 : 1;
    return hasKit ? 0 : 1;
  };
  const tagged = (one: ReturnType<typeof sandbox>) =>
    keeps ? { ...one, tags: { ...one.tags, settings: "claude 30m keep listed" } } : one;
  const answer = (path: string) => {
    if (path === "/") {
      const copies = [
        ...(left ? [{ ...tagged(sandbox("project", id, now)), currentSessionId: run, vcpus }] : []),
        ...(deckLeft || (joinsDeck && sent.some((one) => one.endsWith("/fork")))
          ? [
              {
                ...tagged(sandbox("deck", "deck", now)),
                currentSessionId: run,
                networkPolicy: deckNetwork,
              },
            ]
          : []),
        ...[...bases, ...others, ...(lands === "" || removals > 1 ? forks : [])],
        ...(forks.length === 0 ? [] : joins),
      ];
      return { sandboxes: copies, pagination: { next: null } };
    }
    if (path.endsWith("/interactive")) return { ...pass, url };
    if (path.startsWith("/snapshots/")) {
      const isRemoved = sent.some((one) => one.startsWith("DELETE"));
      const isSavedAnew = sent.some((one) => one.endsWith("/stop"));
      const ends = until === 0 || isSavedAnew ? {} : { expiresAt: until };
      return { snapshot: { status: isRemoved ? "deleted" : "created", ...ends } };
    }
    if (path.endsWith("/fork")) return { sandbox: forks.at(-1) };
    const forked = forks.find(({ name }) => path === `/${name}`);
    if (forked !== undefined) return { sandbox: forked };
    const deck = path.endsWith("/satellite-deck");
    const one = deck ? sandbox("deck", "deck", "running") : sandbox("project", id, "running");
    return { sandbox: { ...one, currentSessionId: run, vcpus } };
  };
  vi.stubGlobal("fetch", (address: URL, init: { method: string; body?: string }) => {
    if (address.host !== "api.vercel.com") {
      const headers = { location: login };
      if (login === "down") return Promise.reject(new Error("no answer"));
      const answered = Number(login);
      if (answered > 0) return Promise.resolve(new Response(null, { status: answered }));
      return Promise.resolve(new Response(null, login === "" ? {} : { status: 302, headers }));
    }
    const path = address.pathname.replace("/v2/sandboxes", "") || "/";
    const request = `${init.method} ${path}${address.searchParams.has("resume") ? " resume" : ""}`;
    const breaks =
      (fails !== "" && request.startsWith(fails)) ||
      (failsAfter !== "" && sent.some((one) => one.startsWith(failsAfter)));
    sent.push(request);
    if (startsAt > 0 && sent.filter((one) => one === "GET /").length === startsAt) {
      [now, run] = ["running", "ses_7"];
    }
    if (wakeLost && address.searchParams.has("resume")) {
      [now, run] = ["running", "ses_2"];
      return Promise.resolve(Response.json({ error: { message: "lost" } }, { status: 500 }));
    }
    if (breaks) {
      const error = { code: reason, message: `acme-team ${token}` };
      const headers = waits === "" ? undefined : { "retry-after": waits };
      return Promise.resolve(Response.json({ error }, { status: code, headers }));
    }
    const body = z
      .looseObject({ args: z.array(z.string()).catch([]) })
      .parse(JSON.parse(init.body ?? "{}"));
    if (path.endsWith("/stop") && due[0] !== request) {
      now = "stopped";
      if (moves) run = "ses_9";
    }
    if (address.searchParams.has("resume")) [now, run] = ["running", "ses_2"];
    if (path.endsWith("/fork")) {
      const made = { ...sandbox("project", id, "running"), currentSessionId: "ses_3" };
      forks.push({
        ...made,
        ...body,
        name: String(body["name"]),
        networkPolicy: opens ? { mode: "allow-all" } : made.networkPolicy,
      });
    }
    const refuses = (status: number) =>
      Promise.resolve(Response.json({ error: { message: "acme-team" } }, { status }));
    if (run === "ses_2" && due[0] !== undefined && request.startsWith(due[0])) {
      due.shift();
      return refuses(500);
    }
    if (lands !== "" && path.endsWith("/fork")) {
      if (lands === "never") forks.length = 0;
      return refuses(500);
    }
    if (lands !== "" && init.method === "DELETE" && (removals += 1) < 3) return refuses(404);
    if (init.method === "PATCH" && "resources" in body) {
      if (refusesSize) return refuses(500);
      vcpus = 4;
    }
    if (init.method === "DELETE") {
      if (path === "/satellite-deck") deckLeft = false;
      else if (path === `/satellite-${id}`) left = false;
      else forks.length = 0;
    }
    if (init.method === "PATCH") notes.push(JSON.parse(init.body ?? ""));
    if (!path.endsWith("/cmd")) return Promise.resolve(Response.json(answer(path)));
    const exitCode = runCommand(body.args);
    const lines = [
      ...(exitCode === 0 ? [{ stream: "stdout", data: prints }] : []),
      ...(says === "" ? [] : [{ stream: "stderr", data: `${says}\n` }]),
      { command: { exitCode } },
    ];
    return Promise.resolve(new Response(lines.map((line) => JSON.stringify(line)).join("\n")));
  });
  return { sent, notes, forks, commands };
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
  expect(answer.headers.get("x-satellite-version")).toBe("9.9.9");
  const whole = await answer.text();
  expect(whole).not.toMatch(/acme-team|c2lnbmF0dXJl/);
  const retryAfter = answer.headers.get("retry-after");
  return { status: answer.status, retryAfter, ...said.parse(JSON.parse(whole)) };
}

beforeEach(() => {
  vi.stubGlobal("satelliteKit", kit);
  vi.stubGlobal("satelliteVersion", "9.9.9");
});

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
    for (const [n, login] of ["", "https://evil.example/sso-api", "404"].entries()) {
      const { sent } = vercel({ login });
      const open = `open-${String(n)}.vercel.app`;
      const answer = await call({ call: "list" }, { host: open, origin: `https://${open}` });
      expect([answer.status, answer.error?.code]).toEqual([503, "refused"]);
      expect(sent).toEqual([]);
    }
  });

  it("refuses a request whose login check failed, says it can be asked again and trusts nothing from it", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    const clock = vi.spyOn(Date, "now").mockReturnValue(2_000_000);
    for (const login of ["down", "429", "502"]) {
      vercel();
      expect((await call({ call: "list" })).status).toBe(200);
      clock.mockReturnValue(Date.now() + 10_001);
      const { sent } = vercel({ login });
      for (const asked of [{ call: "list" }, { call: "stop", ...on }]) {
        const { status, error } = await call(asked);
        expect([login, status, error?.code]).toEqual([login, 502, "failed"]);
      }
      expect(sent).toEqual([]);
      vercel({ login: "" });
      expect((await call({ call: "list" })).status).toBe(503);
    }
  });

  it("trusts a seen login for 10 seconds for a read, and never for anything else", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    const clock = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const proven = async () => {
      vercel();
      expect((await call({ call: "list" })).status).toBe(200);
      const { sent } = vercel({ login: "" });
      expect((await call({ call: "list" })).status).toBe(200);
      return sent;
    };
    const read = await proven();
    expect((await call({ call: "base" })).status).toBe(200);
    expect(read.length).toBeGreaterThan(0);
    for (const asked of [
      { call: "pass", copy: id, session: "ses_1" },
      { call: "key", copy: id, session: "ses_1", id, name: "AnswerKey", since: 0 },
      { call: "close", copy: id, session: "ses_1", id },
      { call: "stop", ...on },
      { call: "wake", ...on },
      { call: "restart", ...on },
      { call: "resize", ...on, size: 4 },
      { call: "retry", ...on },
      { call: "remove", ...on, unpushed: "" },
      { call: "tune", ...on, quiet: "15m" },
      { call: "setup", ...on, setup: "npm ci", seenSetup: "" },
      { call: "variables", ...on, variables: [], seenVariables: seenNone },
      add,
      { call: "add-deck" },
      {
        call: "ask",
        copy: id,
        session: "ses_1",
        channel: "processes.stop",
        request: { pid: 7, started: 1 },
      },
    ]) {
      const sent = await proven();
      const before = sent.length;
      const answer = await call(asked);
      expect([asked.call, answer.status, answer.error?.code]).toEqual([asked.call, 503, "refused"]);
      expect(sent).toHaveLength(before);
    }
    await proven();
    clock.mockReturnValue(1_010_001);
    expect((await call({ call: "list" })).status).toBe(503);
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
    expect((await call({ ...list, pad: "x".repeat(120_000) })).status).toBe(413);
    for (const body of [
      "{",
      { call: "list", extra: 1 },
      { call: "open" },
      { call: "pass", copy: "base", session: "ses_1" },
      { call: "wake", ...asleep, copy: "../base" },
      { call: "stop", copy: id },
      { call: "remove", ...on },
      { call: "remove", ...on, unpushed: "x".repeat(201) },
      { call: "ask", copy: id, channel: "projects.list", request: {} },
      { call: "ask", copy: id, channel: "files.read", request: { path: "a" } },
      { call: "restart", copy: id },
      { call: "restart", ...on, copy: "base" },
      { call: "resize", ...on },
      { call: "resize", ...on, size: 3 },
      { call: "resize", ...on, size: "4" },
      { call: "retry", ...on, setup: "npm ci" },
      { call: "retry", ...on, copy: "deck" },
      { call: "base", copy: "base" },
      { call: "tune", ...on },
      { call: "tune", copy: id, quiet: "15m" },
      { call: "tune", ...on, copy: "base", quiet: "15m" },
      { call: "tune", ...on, quiet: "24h" },
      { call: "tune", ...on, size: 4 },
      {
        call: "tune",
        ...on,
        network: { kind: "listed", hosts: ["https://acme.dev/x"] },
        seenNetwork: closed,
      },
      { call: "tune", ...on, network: { kind: "anywhere", hosts: [] }, seenNetwork: closed },
      { call: "tune", ...on, network: closed, seenNetwork: { kind: "everywhere" } },
      { call: "setup", copy: id, setup: "npm ci", seenSetup: "" },
      { call: "setup", ...on, copy: "deck", setup: "npm ci", seenSetup: "" },
      { call: "setup", ...on, setup: "x".repeat(2001), seenSetup: "" },
      { call: "setup", ...on, setup: "npm ci" },
      { call: "setup", ...on, setup: "npm ci\0rm", seenSetup: "" },
      { call: "tune", ...on, network: closed },
      { call: "variables", ...on, variables: [] },
      { call: "variables", ...on, variables: [], seenVariables: "A" },
      ...[
        { copy: "deck", variables: [] },
        { variables: [{ name: "PATH", value: "/tmp" }] },
        { variables: [{ name: "A=B", value: "" }] },
        { variables: [{ name: "A", value: "a\nb" }] },
      ].map((asked) => ({ call: "variables", ...on, seenVariables: seenNone, ...asked })),
      { ...add, id },
      { ...add, region: "iad1" },
      { ...add, network: { kind: "anywhere" } },
      { ...add, agent: "bash" },
      { ...add, size: 16 },
      { ...add, quiet: "24h" },
      { ...add, setup: "x".repeat(2001) },
      ...[
        "a/b;rm",
        "../x",
        "a/..",
        "https://github.com/a/b",
        "a/b.git",
        `a/${"b".repeat(300)}`,
      ].map((repository) => ({ ...add, repository })),
    ]) {
      expect((await call(body)).status, JSON.stringify(body)).toBe(400);
    }
    const wide = { call: "tune", ...on, network: { kind: "anywhere" }, seenNetwork: closed };
    const variables = [{ name: "A", value: "b" }];
    for (const body of [
      ...[add, { call: "resize", ...on, size: 4 }, wide],
      { call: "setup", ...on, setup: "npm ci", seenSetup: "" },
      { call: "variables", ...on, variables, seenVariables: seenNone },
    ]) {
      expect((await call(body, { origin: "https://evil.example" })).status).toBe(403);
      expect((await call(body, { "x-satellite": null })).status).toBe(403);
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
      { call: "report", copy: id, session: "ses_1", since: null },
      { call: "ask", copy: id, session: "ses_1", channel: "processes.list", request: {} },
      { call: "key", copy: id, session: "ses_1", id, name: "AnswerKey", since: 1 },
      { call: "close", copy: id, session: "ses_1", id },
      { call: "pass", copy: id, session: "ses_1" },
      { call: "stop", ...asleep },
      { call: "wake", ...on },
      { call: "wake", ...asleep, session: "ses_0" },
      { call: "base" },
      { call: "restart", ...on },
      { call: "restart", ...asleep },
      { call: "resize", ...on, size: 4 },
      { call: "retry", ...on },
      { call: "retry", ...asleep },
    ]) {
      await call(body);
    }
    const reads = new Set(sent.filter((one) => !one.startsWith("GET /snapshots/")));
    expect(reads).toEqual(new Set(["GET /"]));
    expect((await call({ call: "wake", ...asleep })).status).toBe(200);
    expect(sent.slice(-2)).toEqual([`PATCH /satellite-${id}`, `GET /satellite-${id} resume`]);
    expect(notes).toMatchObject([{ tags: { unpushed: "? fix/old" } }]);
  });

  it("stops a copy only once its unpushed work is noted", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    const stop = { call: "stop", ...on };
    const { sent, notes } = vercel();
    expect((await call(stop)).status).toBe(200);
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

  it("removes a copy shown as deleted only while Vercel still says its files are gone", async () => {
    const asked = { call: "remove", ...asleep, unpushed: "fix/old", gone: true };
    const kept = vercel({ status: "stopped", until: Date.UTC(2027, 0, 1) });
    expect((await call(asked)).error?.code).toBe("changed");
    expect(kept.sent).not.toContain(`DELETE /satellite-${id}`);
    const gone = vercel({ status: "stopped", fails: "GET /snapshots", code: 404 });
    expect((await call(asked)).status).toBe(200);
    expect(gone.sent).toContain(`DELETE /satellite-${id}`);
  });

  it("removes only the run the question named", async () => {
    const { sent } = vercel();
    const other = { call: "remove", ...on, session: "ses_0", unpushed: "fix/login" };
    expect((await call(other)).error?.code).toBe("changed");
    expect(sent).not.toContain(`DELETE /satellite-${id}`);
  });

  it("reads a report only from the run the page holds", async () => {
    const { sent } = vercel();
    const asked = { call: "report", copy: id, session: "ses_0", since: null };
    expect((await call(asked)).error?.code).toBe("changed");
    expect(sent.some((one) => one.endsWith("/cmd"))).toBe(false);
  });

  it("says a resize lost to another size instead of done", async () => {
    const { sent } = vercel();
    const lost = await call({ call: "resize", ...on, size: 2 });
    expect(lost.error).toEqual({ code: "changed", message: sizeMoved });
    expect(sent).not.toContain(wakes);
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
    expect((await call({ call: "pass", copy: id, session: "ses_1" })).error?.code).toBe("failed");
    vercel({ fails: "POST /sessions", code: 404 });
    expect((await call({ call: "pass", copy: id, session: "ses_1" })).error?.code).toBe(
      "not-found",
    );
  });

  it("gives a terminal's pass only for the run the page saw", async () => {
    const { sent } = vercel();
    const late = await call({ call: "pass", copy: id, session: "ses_0" });
    expect([late.status, late.error?.code]).toEqual([409, "changed"]);
    expect(sent).toEqual(["GET /"]);
  });

  it("tells a key, a close or an ask only to the run the page holds", async () => {
    for (const body of [
      { call: "key", copy: id, session: "ses_1", id, name: "AnswerKey", since: 1 },
      { call: "close", copy: id, session: "ses_1", id },
      { call: "ask", copy: id, session: "ses_1", channel: "processes.list", request: {} },
    ]) {
      const late = vercel();
      const moved = await call({ ...body, session: "ses_0" });
      expect([moved.status, moved.error?.code]).toEqual([409, "changed"]);
      expect(late.sent).toEqual(["GET /"]);
      if (body.call === "ask") continue;
      const { sent } = vercel();
      expect((await call(body)).ok).toBe(true);
      expect(sent.some((one) => one.endsWith("/cmd"))).toBe(true);
    }
  });

  it("passes on how long Vercel asks the page to pause", async () => {
    vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
    const later = new Date(Date.now() + 90_000).toUTCString();
    for (const [world, asked, retryAfter] of [
      [{ fails: "GET /", waits: "300" }, { call: "list" }, "300"],
      [{ fails: "GET /", waits: later }, { call: "list" }, "90"],
      [{ fails: "GET /", waits: "soon" }, { call: "list" }, null],
      [
        { fails: "POST /sessions/ses_1/cmd", waits: "120" },
        { call: "report", copy: id, session: "ses_1", since: null },
        "120",
      ],
    ] as const) {
      vercel({ ...world, code: 429 });
      const answer = await call(asked);
      expect([answer.status, answer.error?.code, answer.retryAfter]).toEqual([
        429,
        "limit",
        retryAfter,
      ]);
    }
  });

  it("reads a run that is just stopping as asleep, and no other refusal", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    const asked = { call: "report", copy: id, session: "ses_1", since: null };
    const world = { fails: "POST /sessions/ses_1", code: 422 };
    for (const reason of ["sandbox_stopping", "sandbox_snapshotting"]) {
      vercel({ ...world, reason });
      expect(await call(asked)).toMatchObject({ status: 409, error: { code: "asleep" } });
    }
    vercel({ ...world, reason: "unprocessable" });
    expect(await call(asked)).toMatchObject({ status: 502, error: { code: "failed" } });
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
    const ask = { call: "ask", copy: id, session: "ses_1", channel: "processes.list", request: {} };
    for (const prints of ["nonsense", '{"ok":true,"value":{"hostile":1}}', '{"ok":false}']) {
      vercel({ prints });
      expect(await call(ask)).toMatchObject({ status: 502, error: { code: "failed" } });
    }
    const error = { code: "asleep", message: "Wait\u202e" };
    vercel({ prints: JSON.stringify({ ok: false, error }) });
    expect((await call(ask)).error).toEqual({ code: "copy-refused", message: "Wait[U+202E]" });
  });

  it("counts a process that already ended as stopped, and no other refusal", async () => {
    const request = { pid: 7, started: 1 };
    const ask = { call: "ask", copy: id, session: "ses_1", channel: "processes.stop", request };
    const refusing = (code: string) => {
      vercel({ prints: JSON.stringify({ ok: false, error: { code, message: "No." } }) });
    };
    refusing("not-found");
    expect(await call(ask)).toMatchObject({ status: 200, ok: true });
    refusing("failed");
    expect((await call(ask)).error).toEqual({ code: "copy-refused", message: "No." });
  });

  it("hands out a pass only for the run that is on and only to Vercel's own host", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    const { sent } = vercel();
    expect((await call({ call: "pass", copy: "deck", session: "ses_1" })).value).toEqual(pass);
    expect(sent.at(-1)).toBe("POST /sessions/ses_1/interactive");
    for (const url of [
      "ws://abc.vercel.run/",
      "wss://abc.vercel.run.evil.example/",
      "wss://abc.vercel.run@evil.example/",
      "wss://evil.example/.vercel.run/",
    ]) {
      vercel({ url });
      expect(await call({ call: "pass", copy: "deck", session: "ses_1" })).toMatchObject({
        status: 502,
        ok: false,
      });
    }
  });

  it("restarts and resizes by a noted stop, then wakes the same copy", async () => {
    const restarted = vercel();
    expect((await call({ call: "restart", ...on })).status).toBe(200);
    const acts = (sent: string[]) =>
      sent.filter((one) => [patch, wakes].includes(one) || one.endsWith("/stop"));
    const stop = "POST /sessions/ses_1/stop";
    expect(acts(restarted.sent)).toEqual([patch, stop, patch, patch, wakes]);

    const resized = vercel();
    expect((await call({ call: "resize", ...on, size: 4 })).status).toBe(200);
    expect(acts(resized.sent)).toEqual([patch, stop, patch, patch, patch, wakes]);
    const resources = { resources: { vcpus: 4, memory: 8192 } };
    expect(resized.notes.filter((one) => JSON.stringify(one).includes("vcpus"))).toEqual([
      resources,
    ]);

    const sleeping = vercel({ status: "stopped" });
    expect((await call({ call: "resize", ...asleep, size: 4 })).status).toBe(200);
    expect(sleeping.notes).toEqual([resources]);
    expect(sleeping.sent).not.toContain(wakes);
  });

  it("wakes nothing when a copy it restarts or resizes moved", async () => {
    for (const body of [
      { call: "restart", ...on },
      { call: "resize", ...on, size: 4 },
    ]) {
      const stale = vercel();
      expect((await call({ ...body, session: "ses_0" })).error?.code).toBe("changed");
      expect(stale.sent).toEqual(["GET /"]);
      const { sent, notes } = vercel({ moves: true });
      expect((await call(body)).error?.code).toBe("changed");
      expect(sent).not.toContain(wakes);
      expect(JSON.stringify(notes)).not.toContain("vcpus");
    }
  });

  it("tries a clone again only in a copy whose clone failed", async () => {
    const retry = { call: "retry", ...on };
    const ready = vercel();
    expect((await call(retry)).error?.code).toBe("changed");
    expect(ready.commands.some((args) => args[1] === "prepare")).toBe(false);
    const failed = vercel({ prints: JSON.stringify({ ...report, step: "failed" }) });
    expect((await call(retry)).status).toBe(200);
    expect(failed.commands.at(-1)?.[1]).toBe("prepare");
  });

  it("puts its script back only into a copy that has none, and only once", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    const ask = { call: "report", copy: id, session: "ses_1", since: null };
    const bare = vercel({ hasKit: false });
    expect((await call(ask)).status).toBe(200);
    expect(bare.commands.map((args) => args.includes(kit.packed))).toEqual([
      ...[false, false, true, false],
    ]);
    const hostile = vercel({ prints: "nonsense" });
    expect((await call(ask)).error?.code).toBe("failed");
    expect(hostile.commands.some((args) => args.includes(kit.packed))).toBe(false);
  });

  it("says what a new copy can start from, with no plan unless the deploy named one", async () => {
    vercel();
    const ready = { ready: true, agents: ["claude"], plan: null };
    expect((await call({ call: "base" })).value).toEqual(ready);
    vi.stubEnv("SATELLITE_PLAN", "pro");
    expect((await call({ call: "base" })).value).toEqual({ ...ready, plan: "pro" });
    vercel({ bases: [] });
    expect((await call({ call: "base" })).value).toMatchObject({ ready: false, agents: [] });
  });

  it("gives an unknown or Hobby plan no 8 vCPU, no 2 hours and a 45 minute run", async () => {
    for (const plan of ["", "hobby", "gold"]) {
      vi.stubEnv("SATELLITE_PLAN", plan);
      const { sent, forks } = vercel();
      for (const body of [
        { call: "resize", ...on, size: 8 },
        { ...add, size: 8 },
        { ...add, quiet: "2h" },
      ]) {
        const { status, error } = await call(body);
        expect([status, error?.code]).toEqual([422, "refused"]);
      }
      expect(sent.every((one) => one === "GET /")).toBe(true);
      expect((await call(add)).status).toBe(200);
      expect(forks[0]?.["timeout"]).toBe(45 * 60_000);
    }
    vi.stubEnv("SATELLITE_PLAN", "pro");
    const { forks } = vercel();
    expect((await call({ ...add, size: 8, quiet: "2h" })).status).toBe(200);
    expect(forks[0]).toMatchObject({ timeout: 20 * 60_000, resources: { vcpus: 8 } });
  });

  it("adds a copy from the base, behind the listed network, under an id of its own", async () => {
    const { sent, forks, commands } = vercel();
    const { value } = await call(add);
    const [made] = forks;
    expect(sent.filter((one) => one.endsWith("/fork"))).toEqual(["POST /satellite-base/fork"]);
    expect(made).toMatchObject({
      region: "fra1",
      tags: {
        ...{ satellite: "project", repository: "acme/new", unpushed: "?" },
        settings: "claude 30m expire listed",
      },
    });
    expect(made?.name).toMatch(/^satellite-[0-9a-f-]{36}$/);
    expect(made?.name).not.toBe(`satellite-${id}`);
    expect(value).toMatchObject({ kind: "project", repository: "acme/new", state: "on" });
    expect(JSON.parse(commands.at(-1)?.at(-1) ?? "")).toEqual({
      ...{ copy: made?.name.replace("satellite-", ""), repository: "acme/new", setup: "npm ci" },
    });
  });

  it("adds nothing without a resting base that holds the agent, twice, or past 20", async () => {
    const other = (repository: string) => {
      const one = sandbox("project", crypto.randomUUID(), "stopped");
      return { ...one, tags: { ...one.tags, repository } };
    };
    for (const world of [
      { bases: [] },
      { bases: [base("stopped", "")] },
      { bases: [base("stopped", "codex=0.179.0")] },
      { bases: [base("running")] },
      { others: [other("ACME/New")] },
      { others: Array.from({ length: 19 }, (_, at) => other(`acme/r${String(at)}`)) },
    ]) {
      const { sent } = vercel(world);
      const { status, error } = await call(add);
      expect([status, error?.code]).toEqual([422, "refused"]);
      expect(sent).toEqual(["GET /"]);
    }
    const twice = vercel({ joins: [other("acme/new")] });
    expect((await call(add)).error?.message).toContain("at the same time");
    expect(twice.sent.at(-1)).toMatch(/^DELETE \/satellite-/);
    expect(twice.commands).toEqual([]);
  });

  it("adds the Deck once, kept and with no repository, from any base that rests", async () => {
    const { sent, forks, commands } = vercel({
      hasDeck: false,
      bases: [base("stopped", "codex=1.0")],
    });
    const { value } = await call({ call: "add-deck" });
    expect(value).toMatchObject({ kind: "deck", id: "deck", repository: null });
    expect(forks[0]).toMatchObject({
      name: "satellite-deck",
      tags: { satellite: "deck", settings: "claude 30m keep listed", unpushed: "-" },
    });
    expect(JSON.parse(commands.at(-1)?.at(-1) ?? "")).toEqual({
      ...{ copy: "deck", repository: null, setup: "" },
    });
    expect(sent.some((one) => one.startsWith("DELETE"))).toBe(false);
    for (const world of [
      {},
      { hasDeck: false, bases: [] },
      { hasDeck: false, bases: [base("running")] },
    ]) {
      const refusing = vercel(world);
      expect((await call({ call: "add-deck" })).status).toBe(422);
      expect(refusing.sent).toEqual(["GET /"]);
    }
  });

  it("never removes a Deck it didn't make and removes the one it couldn't start", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    const theirs = vercel({
      hasDeck: false,
      joinsDeck: true,
      fails: "POST /satellite-base/fork",
      code: 400,
    });
    expect((await call({ call: "add-deck" })).error?.message).toContain("already has");
    expect(theirs.sent.some((one) => one.startsWith("DELETE"))).toBe(false);
    const lost = vercel({ hasDeck: false, joinsDeck: true, fails: "POST /satellite-base/fork" });
    expect((await call({ call: "add-deck" })).value).toMatchObject({ kind: "deck" });
    expect(lost.sent.some((one) => one.startsWith("DELETE"))).toBe(false);
    const broken = vercel({ hasDeck: false, prepares: false });
    expect((await call({ call: "add-deck" })).error?.code).toBe("failed");
    expect(broken.sent.at(-1)).toBe("DELETE /satellite-deck");
  }, 15_000);

  it("says a project copy didn't finish setting up, and prepares it again on Try again", async () => {
    const unprepared = vercel({ unread: "This copy isn't prepared yet." });
    const ask = { call: "report", copy: id, session: "ses_1", since: null };
    const { status, error } = await call(ask);
    expect([status, error?.code]).toEqual([409, "unprepared"]);
    expect(unprepared.commands.some((args) => args[1] === "prepare")).toBe(false);
    expect((await call({ call: "retry", ...on })).status).toBe(200);
    expect(unprepared.commands.filter((args) => args[1] === "prepare")).toHaveLength(1);
  });

  it("prepares a Deck's copy again only when its script says it isn't prepared", async () => {
    const ask = { call: "report", copy: deckCopy, session: "ses_1", since: null };
    const fresh = vercel({ unread: "This copy isn't prepared yet." });
    expect((await call(ask)).status).toBe(200);
    expect(fresh.commands.filter((args) => args[1] === "prepare")).toHaveLength(1);
    for (const world of [
      { unread: "Satellite can't read what this copy holds." },
      {
        unread: "This copy isn't prepared yet.",
        deckNetwork: { mode: "custom", allowedDomains: ["github.com", "files.example.com"] },
      },
    ]) {
      const { commands } = vercel(world);
      expect((await call(ask)).error?.code).not.toBeUndefined();
      expect(commands.some((args) => args[1] === "prepare")).toBe(false);
    }
  });

  it("passes Vercel's pause on for the Deck's fork, and says a lost Deck may be left", async () => {
    const paused = vercel({ hasDeck: false, fails: "POST /satellite-base/fork", code: 429 });
    expect((await call({ call: "add-deck" })).error?.code).toBe("limit");
    expect(paused.sent.filter((one) => one === "GET /")).toHaveLength(1);
    vercel({ hasDeck: false, fails: "POST /satellite-base/fork" });
    const lost = await call({ call: "add-deck" });
    expect(lost.error?.code).toBe("unconfirmed");
    expect(lost.error?.message).toContain("may be left in satellite-cloud");
  }, 15_000);

  it("refuses a Deck found on a wider network after a lost answer, and leaves it alone", async () => {
    for (const deckNetwork of [
      { mode: "allow-all" },
      { mode: "custom", allowedDomains: ["github.com", "files.example.com"] },
    ]) {
      const { sent, commands } = vercel({
        ...{ hasDeck: false, joinsDeck: true, deckNetwork },
        fails: "POST /satellite-base/fork",
      });
      const { status, error } = await call({ call: "add-deck" });
      expect([status, error?.code]).toEqual([422, "refused"]);
      expect(error?.message).toContain("wider network");
      expect(sent.filter((one) => !one.startsWith("GET"))).toEqual(["POST /satellite-base/fork"]);
      expect(commands).toEqual([]);
    }
  }, 15_000);

  it("removes a copy that couldn't start, and says so when it can't", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    for (const world of [{ prepares: false }, { fails: "POST /satellite-base/fork" }]) {
      const { sent } = vercel(world);
      expect(await call(add)).toMatchObject({
        ...{
          status: 502,
          error: { code: "failed", message: "The new copy didn't start. Try again." },
        },
      });
      expect(sent.at(-1)).toMatch(/^DELETE \/satellite-[0-9a-f-]{36}$/);
    }
    const late = vercel({ failsAfter: "POST /satellite-base/fork", code: 404 });
    expect((await call(add)).error?.code).toBe("unconfirmed");
    expect(late.sent.filter((one) => /^GET \/satellite-[0-9a-f-]{36}$/.test(one))).toHaveLength(2);
    expect(late.sent.filter((one) => one.startsWith("DELETE"))).toEqual([]);
    vercel({ failsAfter: "POST /satellite-base/fork" });
    const left = await call(add);
    expect(left.error?.code).toBe("unconfirmed");
    expect(left.error?.message).toContain("may be left in satellite-cloud");
  });

  it("cleans up nothing after a fork Vercel refused, and passes its pause on", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    for (const [code, answer] of [
      [429, "limit"],
      [422, "failed"],
    ] as const) {
      const { sent } = vercel({ fails: "POST /satellite-base/fork", code });
      expect((await call(add)).error?.code).toBe(answer);
      expect(sent.filter((one) => one.startsWith("DELETE"))).toEqual([]);
      expect(sent.at(-1)).toBe("POST /satellite-base/fork");
    }
  });

  it("finds a copy that landed after Vercel lost its answer, or says one may be left", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    const late = vercel({ lands: "late" });
    expect((await call(add)).error?.code).toBe("failed");
    expect(late.sent.filter((one) => one.startsWith("DELETE"))).toHaveLength(3);
    expect(late.forks).toEqual([]);
    vercel({ lands: "never" });
    const lost = await call(add);
    expect(lost.error?.code).toBe("unconfirmed");
    expect(lost.error?.message).toContain("may be left in satellite-cloud");
  });

  it("says a copy on a wider network may still run when it can't be removed", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    vercel({ failsAfter: "POST /satellite-base/fork", opens: true });
    const { error } = await call(add);
    expect(error?.code).toBe("unconfirmed");
    expect(error?.message).toContain("may still be running");
  });

  it("says a copy is asleep when it stopped and didn't start again", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    const resize = { call: "resize", ...on, size: 4 };
    for (const [body, world, words] of [
      [{ call: "restart", ...on }, { fails: wakes }, "didn't start again"],
      [resize, { fails: wakes }, "didn't start again"],
      [resize, { refusesSize: true }, "kept its old size"],
    ] as const) {
      vercel(world);
      const { error } = await call(body);
      expect(error?.message).toContain(words);
      expect(error?.message).toContain("asleep now");
    }
  });

  it("restarts and resizes the Deck's copy", async () => {
    for (const body of [
      { call: "restart", ...on, copy: "deck" },
      { call: "resize", ...on, copy: "deck", size: 4 },
    ]) {
      const { sent } = vercel();
      expect((await call(body)).status).toBe(200);
      expect(sent.at(-1)).toBe("GET /satellite-deck resume");
    }
  });

  it("leaves out a project's sandbox named after the Deck's fixed ids", async () => {
    const named = [deckId, deckCopyId].map((one) => sandbox("project", one, "running"));
    vercel({ others: named });
    expect((await call({ call: "list" })).value).toHaveLength(2);
    expect((await call({ call: "pass", copy: deckCopyId, session: "ses_1" })).error?.code).toBe(
      "not-found",
    );
  });

  it("asks a copy only about itself and lists its processes under its own place", async () => {
    const workspace = { projectId: "1c7a3e1f-7b4d-4d2f-8b63-1d9a6e4c8b22", workspace: "main" };
    const row = {
      ...{ workspace, session: id, pid: 100, started: 1, command: "npm run dev", cut: false },
      ports: [{ port: 5173, url: "http://127.0.0.1:5173/" }],
    };
    const value = { at: 1, rows: [row], more: [] };
    for (const [copy, inside, place] of [
      ["deck", deckId, deckCopyId],
      [id, id, id],
    ] as const) {
      const { commands } = vercel({ prints: JSON.stringify({ ok: true, value }) });
      const find = { workspace, query: "cart" };
      await call({ call: "ask", copy, session: "ses_1", channel: "files.find", request: find });
      expect(JSON.parse(commands.at(-1)?.at(-1) ?? "")).toMatchObject({
        request: { ...find, workspace: { projectId: inside, workspace: "main" } },
      });
      const listed = await call({
        call: "ask",
        copy,
        session: "ses_1",
        channel: "processes.list",
        request: {},
      });
      expect(listed.value).toMatchObject({
        rows: [{ workspace: { projectId: place }, ports: [{ port: 5173, url: null }] }],
      });
    }
  });

  it("removes the Deck's copy with no unpushed work to name", async () => {
    const remove = { call: "remove", ...on, copy: "deck" };
    const { sent } = vercel();
    expect((await call({ ...remove, unpushed: "fix/login" })).error?.code).toBe("changed");
    expect((await call({ ...remove, unpushed: "" })).status).toBe(200);
    expect(sent.filter((one) => one.startsWith("DELETE"))).toEqual(["DELETE /satellite-deck"]);
  });

  it("lists a sleeping copy with the day Vercel deletes its files, or as kept", async () => {
    const until = Date.UTC(2027, 0, 1);
    vi.spyOn(Date, "now").mockReturnValue(until - 1e9);
    for (const [world, said] of [
      [{}, { keep: true, deletedAt: null }],
      [
        { fails: "GET /snapshots", code: 404 },
        { keep: false, deletedAt: 0 },
      ],
      [
        { fails: "GET /snapshots", code: 500 },
        { keep: false, deletedAt: null },
      ],
      [
        { fails: "GET /snapshots", code: 500, keeps: true },
        { keep: true, deletedAt: null },
      ],
    ] as const) {
      const { sent } = vercel({ status: "stopped", ...world });
      expect((await call({ call: "list" })).value).toMatchObject([said, said]);
      expect(sent).toHaveLength(3);
    }
    const dated = { keep: false, deletedAt: until };
    const ends = vercel({ status: "stopped", until });
    expect((await call({ call: "list" })).value).toMatchObject([dated, dated]);
    expect((await call({ call: "list" })).value).toMatchObject([dated, dated]);
    expect(ends.sent.filter((one) => one.startsWith("GET /snapshots/"))).toHaveLength(2);
    vi.spyOn(Date, "now").mockReturnValue(until);
    const later = vercel({ status: "stopped" });
    await call({ call: "list" });
    expect(later.sent).toHaveLength(3);
    const awake = vercel();
    await call({ call: "list" });
    expect(awake.sent).toEqual(["GET /"]);
  });

  it("changes nothing in a copy that moved to another run or state", async () => {
    const changes = [
      { call: "tune", network: { kind: "anywhere" }, seenNetwork: closed },
      { call: "tune", keep: true },
      { call: "setup", setup: "npm ci", seenSetup: "" },
      { call: "variables", variables: [{ name: "A", value: "b" }], seenVariables: seenNone },
    ];
    for (const change of changes) {
      for (const [world, seen] of [
        [{}, { ...on, session: "ses_0" }],
        [{}, { ...on, madeAt: 2 }],
        [{}, asleep],
        [{ status: "stopped" }, on],
        [{ status: "stopping" }, { ...on, state: "stopping" }],
      ] as const) {
        const { sent } = vercel(world);
        expect((await call({ ...change, ...seen })).error?.code).toBe("changed");
        expect(sent.every((one) => one === "GET /")).toBe(true);
      }
    }
  });

  it("tunes the copy and its run without waking it, and gives no 2 hours without Pro", async () => {
    const { sent, notes } = vercel({ status: "stopped" });
    expect((await call({ call: "tune", ...asleep, quiet: "15m" })).status).toBe(200);
    expect(sent).toEqual(["GET /", patch]);
    expect(notes).toMatchObject([{ tags: { settings: "claude 15m expire listed" } }]);
    const free = vercel();
    expect((await call({ call: "tune", ...on, quiet: "2h" })).error?.code).toBe("refused");
    expect(free.sent).toEqual(["GET /"]);
    const open = vercel();
    const network = { kind: "listed", hosts: ["docs.acme.dev"] };
    await call({ call: "tune", ...on, network, seenNetwork: closed });
    expect(open.sent).toContain("POST /sessions/ses_1/network-policy");
    expect(JSON.stringify(open.notes)).toContain("docs.acme.dev");
  });

  it("refuses a change made from a page that saw another network, setup or variables", async () => {
    const seenOther = { kind: "listed", hosts: ["docs.acme.dev"] };
    const variables = [{ name: "A", value: "b" }];
    for (const body of [
      { call: "tune", ...on, network: { kind: "anywhere" }, seenNetwork: seenOther },
      { call: "tune", ...on, network: closed, seenNetwork: { kind: "anywhere" } },
      { call: "setup", ...on, setup: "make", seenSetup: "npm ci" },
      { call: "variables", ...on, variables, seenVariables: await stampOf(variables) },
    ]) {
      const { sent, commands } = vercel();
      expect((await call(body)).error?.code, JSON.stringify(body)).toBe("changed");
      expect(sent.some((one) => one.startsWith("PATCH") || one.endsWith("network-policy"))).toBe(
        false,
      );
      expect(commands.every((args) => args[1] === "report")).toBe(true);
    }
  });

  it("wakes a sleeping copy for Keep, stops it and confirms its files stay", async () => {
    const { sent, notes } = vercel({ status: "stopped", until: Date.now() + 1e9 });
    expect((await call({ call: "tune", ...asleep, keep: true })).status).toBe(200);
    expect(sent.indexOf(wakes)).toBeGreaterThan(0);
    expect(sent.indexOf("POST /sessions/ses_2/stop")).toBeGreaterThan(sent.indexOf(wakes));
    expect(sent).toContain(`GET /snapshots/snap_${id}`);
    expect(JSON.stringify(notes)).toContain('"snapshotExpiration":0');
  });

  it("keeps a sleeping copy only in the run the page saw, and says when a lost wake left it awake", async () => {
    const until = Date.now() + 1e9;
    const moved = vercel({ status: "stopped", until, startsAt: 2 });
    expect((await call({ call: "tune", ...asleep, keep: true })).error?.code).toBe("changed");
    expect(moved.sent).not.toContain(wakes);
    const lost = vercel({ status: "stopped", until, wakeLost: true });
    const answer = await call({ call: "tune", ...asleep, keep: true });
    expect([answer.status, answer.error?.code]).toEqual([502, "failed"]);
    expect(answer.error?.message).toContain("That copy is awake now.");
    expect(lost.sent.filter((one) => one.endsWith("/stop"))).toEqual([]);
    for (const code of [409, 500]) {
      const refused = vercel({ status: "stopped", until, fails: wakes, code });
      expect((await call({ call: "tune", ...asleep, keep: true })).ok).toBe(false);
      expect(refused.sent.filter((one) => one.endsWith("/stop"))).toEqual([]);
      expect(refused.sent.filter((one) => one === "GET /")).toHaveLength(code === 500 ? 3 : 2);
    }
  });

  it("stops a copy it woke for Keep when a later step fails, or says that it's awake", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    const stops = "POST /sessions/ses_2/stop";
    const first = "Vercel refused that. Try again.";
    const awake = `${first} That copy is awake now. Stop it when you don't need it.`;
    for (const [stumbles, message, tried, state] of [
      [[patch], first, 1, "asleep"],
      [[stops], first, 2, "asleep"],
      [[patch, stops], awake, 1, "on"],
      [[stops, stops], awake, 2, "on"],
    ] as const) {
      const { sent } = vercel({
        ...{ status: "stopped", until: Date.now() + 1e9, stumbles: [...stumbles] },
      });
      const { status, error } = await call({ call: "tune", ...asleep, keep: true });
      expect([status, error]).toEqual([502, { code: "failed", message }]);
      expect(sent.filter((one) => one === stops)).toHaveLength(tried);
      const { value } = await call({ call: "list" });
      expect(value).toMatchObject([{ id, state }, {}]);
    }
  });

  it("hands a copy the largest variables and its setup, and repeats neither in an answer or log", async () => {
    const logged = vi.spyOn(console, "error").mockReturnValue();
    const variables = Array.from({ length: 30 }, (_, at) => ({
      name: `NAME_${String(at)}`,
      value: "\u00e9".repeat(1600),
    }));
    const kept = vercel();
    const asked = { call: "variables", ...on, variables, seenVariables: seenNone };
    expect((await call(asked)).value).toBeNull();
    expect(kept.commands.map((args) => args[1])).toEqual(["report", "variables"]);
    expect(JSON.parse(kept.commands[1]?.[2] ?? "")).toEqual({ variables });
    const ran = vercel();
    expect((await call({ call: "setup", ...on, setup: "npm ci", seenSetup: "" })).status).toBe(200);
    expect(ran.commands[1]?.slice(1)).toEqual(["setup", JSON.stringify({ setup: "npm ci" })]);
    const secret = [{ name: "A", value: "hunter-2" }];
    for (const world of [{ hasKit: false }, { fails: "POST /sessions/ses_1/cmd", code: 400 }]) {
      vercel(world);
      const asked = { call: "variables", ...on, variables: secret, seenVariables: seenNone };
      const { status, error } = await call(asked);
      expect([status, error?.code]).toEqual([502, "failed"]);
      expect(error?.message).not.toContain("hunter");
    }
    expect(JSON.stringify(logged.mock.calls)).not.toContain("hunter");
  });
});
