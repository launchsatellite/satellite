import { createHash } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { deckId } from "../../src/shared/deck.ts";

const sandbox = z.looseObject({ name: z.string(), tags: z.record(z.string(), z.string()) });
const saved = z.object({
  project: z.boolean(),
  grok: z.boolean(),
  web: z.string().nullable(),
  sandboxes: z.record(z.string(), sandbox),
});
const made = z.object({
  name: z.string(),
  region: z.string(),
  timeout: z.number(),
  snapshotExpiration: z.number(),
  tags: z.record(z.string(), z.string()),
});
const policy = z.object({ allow: z.array(z.string()) });
const held = z.object({
  setup: z.string(),
  variables: z.array(z.object({ name: z.string(), value: z.string() })),
});
const changed = z.object({
  networkPolicy: z.unknown().optional(),
  snapshotExpiration: z.number().optional(),
  tags: z.record(z.string(), z.string()).optional(),
  resources: z.object({ vcpus: z.number() }).optional(),
});
const command = z.object({ args: z.array(z.string()) });
export const standInSandboxesFile = "stand-in-sandboxes.json";
const project = {
  id: "prj_verify",
  name: "satellite-cloud",
  ssoProtection: { deploymentType: "all" },
};
const runName = /^\/v2\/sandboxes\/sessions\/ses-(satellite-[a-z0-9-]+)(\/[a-z-]+)?$/;
const snapshotName = /^\/v2\/sandboxes\/snapshots\/snap-(satellite-[a-z0-9-]+)$/;
const sandboxName = /^\/v2\/sandboxes\/(satellite-[a-z0-9-]+)(\/fork)?$/;
const opened = z.object({
  id: z.string(),
  program: z.string(),
  agent: z.string().nullable(),
  workspace: z.string(),
});
const deckSandbox = "satellite-deck";
const workspace = { ahead: 0, behind: 0, changed: 0, inside: null };
const workspaces = [
  {
    ...{ ...workspace, key: "main", name: null, branch: "main", outside: false },
    folder: "~/projects/shop",
  },
  {
    ...{
      ...workspace,
      key: "7b1f0c52-3c1e-4c55-9a0e-5d1f2a3b4c5d",
      name: "fix-login",
      branch: "fix/login",
      outside: false,
    },
    ...{ ahead: 2, folder: "~/projects/shop.worktrees/fix-login" },
  },
];

const deckWorkspace = {
  ...{ key: "main", name: null, branch: null, ahead: null, behind: null, changed: null },
  ...{ outside: false, inside: null, folder: "~/deck" },
};

function projectIn(sandbox: string): string {
  return sandbox === deckSandbox ? deckId : sandbox.replace("satellite-", "");
}

function sessionsFile(folder: string, sandbox: string): string {
  return join(folder, `stand-in-sessions-${sandbox}.json`);
}

function sessionsIn(folder: string, sandbox: string): z.output<typeof opened>[] {
  const file = sessionsFile(folder, sandbox);
  return existsSync(file) ? z.array(opened).parse(JSON.parse(readFileSync(file, "utf8"))) : [];
}

function keepSessions(folder: string, sandbox: string, sessions: z.output<typeof opened>[]): void {
  writeFileSync(sessionsFile(folder, sandbox), JSON.stringify(sessions));
}

export function openSession(folder: string, sandbox: string, call: string): boolean {
  const asked: unknown = JSON.parse(call);
  const one = opened.parse(asked);
  const kept = sessionsIn(folder, sandbox);
  const isAttach = z.object({ attach: z.literal(true) }).safeParse(asked).success;
  if (isAttach && !kept.some(({ id }) => id === one.id)) return false;
  keepSessions(folder, sandbox, [...kept.filter(({ id }) => id !== one.id), one]);
  return true;
}

export function putToSleep(folder: string, sandbox: string): void {
  const file = join(folder, standInSandboxesFile);
  const state = saved.parse(JSON.parse(readFileSync(file, "utf8")));
  Object.assign(state.sandboxes[sandbox] ?? {}, {
    ...{ status: "stopped", statusUpdatedAt: Date.now(), currentSnapshotId: `snap-${sandbox}` },
    savedFor: state.sandboxes[sandbox]?.["snapshotExpiration"],
  });
  writeFileSync(file, JSON.stringify(state));
}

export function heldFile(folder: string, sandbox: string): string {
  return join(folder, `stand-in-held-${sandbox}.json`);
}

function heldIn(folder: string, sandbox: string): z.output<typeof held> {
  const file = heldFile(folder, sandbox);
  return existsSync(file)
    ? held.parse(JSON.parse(readFileSync(file, "utf8")))
    : { setup: "", variables: [] };
}

function hold(folder: string, sandbox: string, call: string): void {
  const said = Object.entries(z.record(z.string(), z.unknown()).parse(JSON.parse(call)));
  const given = Object.fromEntries(said.filter(([, value]) => value !== null));
  const next = { ...heldIn(folder, sandbox), ...held.partial().parse(given) };
  writeFileSync(heldFile(folder, sandbox), JSON.stringify(next));
}

const asked = z.object({
  channel: z.string(),
  request: z.object({
    ...{ pid: z.int().optional(), started: z.number().optional() },
    workspace: z.object({ projectId: z.string() }).optional(),
  }),
});
const cart = {
  ...{ path: "src/cart.ts", from: null, letter: "M", tracked: true, kind: "text" },
  ...{ added: 1, removed: 1, stamp: "cart-1", stamped: true },
};
const openPull = {
  ...{ kind: "found", number: 7, url: "https://github.com/acme/shop/pull/7", host: "github.com" },
  ...{ state: "open", base: "main", head: "fix/login", crossRepository: false, branch: "main" },
  ...{ mergeable: "mergeable", mergeState: "blocked", review: "none", reviewers: [], needs: [] },
  ...{ counts: { failed: 1, pending: 0, passed: 0, total: 1 }, headOid: null, detail: null },
  checks: [
    {
      ...{ name: "<img src=x onerror=alert(1)>\u202etest", workflow: null, result: "failed" },
      ...{ url: "https://github.com/acme/shop/actions/runs/1", job: "12" },
    },
  ],
};
const entry = (name: string, kind: string) => ({ name, kind, ignored: false });

function stoppedFile(folder: string, sandbox: string, session: string): string {
  return join(folder, `stand-in-stopped-${sandbox}-${session}`);
}

function processesIn(folder: string, sandbox: string) {
  const projectId = projectIn(sandbox);
  const all = sessionsIn(folder, sandbox).map(({ id, workspace: key }, index) => ({
    ...{ workspace: { projectId, workspace: key }, session: id, pid: 100 + index, started: 1 },
    ...{ command: "npm run dev", cut: false },
    ports: [{ port: 5173, url: "http://127.0.0.1:5173/" }],
  }));
  return all.filter(({ session }) => !existsSync(stoppedFile(folder, sandbox, session)));
}

function stopProcess(
  folder: string,
  sandbox: string,
  { pid, started }: z.output<typeof asked>["request"],
): object {
  const row = processesIn(folder, sandbox).find(
    (one) => one.pid === pid && one.started === started,
  );
  if (row === undefined) {
    const error = { code: "not-found", message: "That process already ended." };
    return { ok: false, error };
  }
  writeFileSync(stoppedFile(folder, sandbox, row.session), "");
  return { ok: true, value: {} };
}

function answerTo(channel: string, folder: string, rows: () => object[]): unknown {
  switch (channel) {
    case "changes.list":
      return {
        ...{ branch: "main", settledHead: null, base: "origin/main", ahead: 1, behind: 0 },
        conflict: null,
        commits: {
          ...{ entries: [{ oid: "b72219c", subject: "feat: a cart" }], more: false, recent: false },
        },
        changes: { kind: "files", files: [cart], more: 0, longPaths: 0, untrackedLeftOut: false },
      };
    case "changes.file":
      return { kind: "text", original: "const cart = 1;\n", modified: "const cart = 2;\n" };
    case "files.list":
      return {
        folders: [
          {
            path: "",
            listing: {
              ...{ state: "listed", more: 0 },
              entries: [entry("src", "folder"), entry("cloud.md", "file")],
            },
          },
        ],
      };
    case "files.read":
      return { kind: "text", text: "Read in the copy\n", stamp: "cloud-1" };
    case "files.find":
      return { kind: "found", paths: ["cloud.md"] };
    case "pullRequest.read":
      return existsSync(join(folder, "..", "copy-pr"))
        ? openPull
        : { kind: "absent", reason: "not-pushed" };
    case "pullRequest.log":
      return { kind: "lines", lines: ["<b>1 test failed</b>"], more: false };
    case "processes.list":
      return { at: 1, rows: rows(), more: [] };
    default:
      return {};
  }
}

function quietFor(folder: string): number {
  return existsSync(join(folder, "..", "copy-quiet")) ? 26 * 60_000 : 0;
}

function changedAt(folder: string, one: z.output<typeof sandbox>): number {
  const days = existsSync(join(folder, "..", "copy-gone"))
    ? 31
    : existsSync(join(folder, "..", "copy-old"))
      ? 25
      : 0;
  const unused = one["status"] === "stopped" ? days * 24 * 3_600_000 : 0;
  return Number(one["statusUpdatedAt"]) - quietFor(folder) - unused;
}

function statusIn(folder: string): string {
  if (existsSync(join(folder, "..", "copy-asks"))) return "needs-you";
  if (existsSync(join(folder, "..", "copy-done"))) return "done";
  return existsSync(join(folder, "..", "copy-works")) ? "working" : "idle";
}

function unpushedNames(folder: string): string[] {
  return existsSync(join(folder, "..", "copy-commits"))
    ? ["fix/login", "feat/cart"]
    : ["fix/login"];
}

function reportOf(folder: string, sandbox: string) {
  const isDeck = sandbox === deckSandbox;
  const isReady = isDeck || existsSync(join(folder, "..", "copy-signed-in"));
  const sessions = sessionsIn(folder, sandbox).map((one) => ({
    ...{
      ...one,
      title: "",
      state: "running",
      status: statusIn(folder),
      failure: null,
    },
    ...{ reported: true, since: 1, activeAt: 1, createdAt: 1, places: [] },
  }));
  const report = {
    ...{
      version: "0",
      at: 1 + quietFor(folder),
      activeAt: 1,
      step: isReady ? "ready" : "github",
      setup: "none",
      setupCommand: heldIn(folder, sandbox).setup,
      variables: heldIn(folder, sandbox).variables,
    },
    ...{
      github: isReady && !isDeck ? { account: "octocat" } : null,
      problem: null,
      workspaces: isDeck ? [deckWorkspace] : isReady ? workspaces : [],
      agents: ["claude", "codex"],
      sessions,
    },
    unpushed: isReady ? { names: isDeck ? [] : unpushedNames(folder), more: 0 } : null,
  };
  const stamp = createHash("sha256").update(JSON.stringify(report)).digest("hex");
  return { ...report, stamp };
}

export async function answerSandboxes(
  folder: string,
  method: string,
  path: string,
  sent: () => string = () => readFileSync(0, "utf8"),
  resume = false,
): Promise<unknown> {
  const file = join(folder, standInSandboxesFile);
  const state = saved.parse(
    existsSync(file)
      ? JSON.parse(readFileSync(file, "utf8"))
      : { project: false, grok: false, web: null, sandboxes: {} },
  );
  const body = (): unknown => JSON.parse(sent());
  const keep = (answer: unknown) => {
    writeFileSync(file, JSON.stringify(state));
    return answer;
  };
  const wide = join(folder, "..", "copy-wide");
  if (existsSync(wide)) {
    rmSync(wide);
    for (const one of Object.values(state.sandboxes)) one["networkPolicy"] = { mode: "allow-all" };
    keep({});
  }
  const replaced = join(folder, "..", "deck-replaced");
  const deck = state.sandboxes[deckSandbox];
  if (existsSync(replaced) && deck !== undefined) {
    rmSync(replaced);
    deck["createdAt"] = Number(deck["createdAt"]) + 1;
    keep({});
  }
  if (path === "/v11/projects" && method === "POST") {
    state.project = true;
    return keep(project);
  }
  if (!state.project) return undefined;
  if (path === "/v9/projects/satellite-cloud" || path === "/v9/projects/prj_verify") {
    const production =
      state.web === null ? null : { id: "dpl_verify", alias: ["satellite-verify.vercel.app"] };
    return { ...project, targets: { production } };
  }
  if (path === "/v4/aliases") return { aliases: [] };
  if (path === "/v6/deployments") {
    const meta = { satellite: state.web };
    return { deployments: state.web === null ? [] : [{ uid: "dpl_verify", meta }] };
  }
  if (path === "deploy") {
    await delay(700);
    state.web = method;
    return keep({});
  }
  if (path === "/v2/sandboxes") {
    const sandboxes = Object.values(state.sandboxes).map((one) => ({
      ...one,
      statusUpdatedAt: changedAt(folder, one),
    }));
    return { sandboxes, pagination: { next: null } };
  }
  const [, named, fork] = sandboxName.exec(path) ?? [];
  if (path === "/v3/sandboxes" || fork !== undefined) {
    const { name, region, timeout, tags, snapshotExpiration } = made.parse(body());
    const times = { createdAt: Date.now(), statusUpdatedAt: Date.now() };
    const networkPolicy = fork === undefined ? { mode: "allow-all" } : { mode: "deny-all" };
    const one = {
      ...{ name, region, timeout, tags, snapshotExpiration, ...times, vcpus: 2, networkPolicy },
      ...{ status: "running", currentSessionId: `ses-${name}` },
    };
    state.sandboxes[name] = one;
    if (fork !== undefined) await delay(700);
    keep({});
    return existsSync(join(folder, "..", "copy-lost")) ? undefined : { sandbox: one };
  }
  const [, kept] = snapshotName.exec(path) ?? [];
  if (kept !== undefined) {
    const of = state.sandboxes[kept];
    if (of === undefined) return undefined;
    if (existsSync(join(folder, "..", "copy-deleted"))) return { snapshot: { status: "deleted" } };
    const given = Number(of["savedFor"]);
    const ends = given === 0 ? {} : { expiresAt: changedAt(folder, of) + given };
    return { snapshot: { status: "created", ...ends } };
  }
  const [, running, action] = runName.exec(path) ?? [];
  const one = state.sandboxes[named ?? running ?? ""];
  if (one === undefined) return undefined;
  if (named !== undefined) {
    if (method === "DELETE") {
      rmSync(heldFile(folder, named), { force: true });
      rmSync(sessionsFile(folder, named), { force: true });
      state.sandboxes = Object.fromEntries(
        Object.entries(state.sandboxes).filter(([name]) => name !== named),
      );
      return keep({});
    }
    if (method === "PATCH") {
      const { tags, resources, networkPolicy, snapshotExpiration } = changed.parse(body());
      const { data: listed } = policy.safeParse(networkPolicy);
      if (tags !== undefined) one.tags = tags;
      if (resources !== undefined) one["vcpus"] = resources.vcpus;
      if (snapshotExpiration !== undefined) one["snapshotExpiration"] = snapshotExpiration;
      if (networkPolicy !== undefined) {
        one["networkPolicy"] =
          listed === undefined ? networkPolicy : { mode: "custom", allowedDomains: listed.allow };
      }
    } else if (resume) Object.assign(one, { status: "running", statusUpdatedAt: Date.now() });
    return keep({ sandbox: one });
  }
  const run = { id: one["currentSessionId"], status: "running", createdAt: 1, timeout: 900_000 };
  if (action === "/stop") {
    const currentSnapshotId = `snap-${one.name}`;
    Object.assign(one, { status: "stopped", statusUpdatedAt: Date.now(), currentSnapshotId });
    if (!existsSync(join(folder, "..", "copy-unsure"))) one["savedFor"] = one["snapshotExpiration"];
    await delay(1500);
    return keep({ session: run });
  }
  if (action === "/network-policy") {
    return { session: { ...run, networkPolicy: one["networkPolicy"] } };
  }
  if (action === "/interactive" && running !== undefined) {
    const pass = { url: `wss://${running}.vercel.run/`, token: "stand-in-pass-for-one-terminal" };
    return one["status"] === "running" ? pass : undefined;
  }
  if (action !== "/cmd" || running === undefined) return undefined;
  const { args } = command.parse(body());
  if (one["status"] === "stopped") return undefined;
  if (args.includes("report") && !existsSync(heldFile(folder, running))) {
    return [
      { stream: "stderr", data: "This copy isn't prepared yet.\n" },
      { command: { exitCode: 1 } },
    ];
  }
  if (args.includes("report")) {
    const asked = args.at(-1) ?? "";
    await delay(100);
    for (let waits = 0; waits < 14 && asked.includes(reportOf(folder, running).stamp); waits += 1) {
      await delay(100);
    }
    return [
      { stream: "stdout", data: JSON.stringify(reportOf(folder, running)) },
      { command: { exitCode: 0 } },
    ];
  }
  if (args.includes("ask")) {
    await delay(300);
    const { channel, request } = asked.parse(JSON.parse(args.at(-1) ?? ""));
    const place = request.workspace?.projectId ?? projectIn(running);
    const elsewhere = { code: "not-found", message: "That project is not in this copy." };
    const answer =
      place !== projectIn(running)
        ? { ok: false, error: elsewhere }
        : channel === "processes.stop"
          ? stopProcess(folder, running, request)
          : { ok: true, value: answerTo(channel, folder, () => processesIn(folder, running)) };
    return [{ stream: "stdout", data: JSON.stringify(answer) }, { command: { exitCode: 0 } }];
  }
  if (args.includes("close")) {
    const { id } = opened.pick({ id: true }).parse(JSON.parse(args.at(-1) ?? ""));
    keepSessions(
      folder,
      running,
      sessionsIn(folder, running).filter((one) => one.id !== id),
    );
    return [{ stream: "stdout", data: "{}" }, { command: { exitCode: 0 } }];
  }
  const script = args.at(-1) ?? "";
  if (args.includes("prepare") && existsSync(join(folder, "..", "copy-fails"))) {
    return [{ command: { exitCode: 1 } }];
  }
  if (["prepare", "setup", "variables"].some((verb) => args.includes(verb))) {
    hold(folder, running, script);
  }
  await delay(700);
  if (script.includes("--version")) {
    const grok = state.grok ? "grok 2.0.25 (stand-in)" : "";
    const data = `claude 2.1.353 (Claude Code)\ncodex codex-cli 0.179.0\ngrok ${grok}\n`;
    return [{ stream: "stdout", data }, { command: { exitCode: 0 } }];
  }
  if (script.includes("grok")) state.grok = true;
  return keep([{ command: { exitCode: 0 } }]);
}
