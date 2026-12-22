import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  defaultInterfaceState,
  type AgentState,
  type ToolCheck,
} from "../../shared/bridge-contract.ts";
import { setupChars } from "../../shared/cloud-choices.ts";
import type { BridgeHandler, BridgeHandlers, BridgeOwner } from "./registry.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import { createBridgeRouter } from "./registry.ts";

const terminalId = "6f1c2a7e-3b4d-4c5e-9f60-718293a4b5c6";
const toolCheck: ToolCheck = {
  git: { state: "ready", version: "2.50.1" },
  gh: { state: "signed-out", reason: "none" },
  claude: {
    state: "missing",
    fix: { kind: "command", text: "curl -fsSL https://claude.ai/install.sh | bash" },
  },
};
const look = { projectId: terminalId, hue: "sky", seed: 0, image: null } as const;
const profile = {
  id: terminalId,
  name: "Work",
  hue: "sky",
  parts: { claude: "/profiles/work/claude", codex: null },
  shown: { claude: "/profiles/work/claude", codex: null },
} as const;
const codexCheck: AgentState = { state: "too-old", version: "0.171.0", minimum: "0.172.0" };
const grokCheck: AgentState = { state: "too-old", version: "1.0.106", minimum: "2.0.13" };

function spies() {
  const handlers = {
    "tools.check": vi.fn<BridgeHandler<"tools.check">>(() => Promise.resolve(toolCheck)),
    "tools.check-codex": vi.fn<BridgeHandler<"tools.check-codex">>(() =>
      Promise.resolve(codexCheck),
    ),
    "tools.check-grok": vi.fn<BridgeHandler<"tools.check-grok">>(() => Promise.resolve(grokCheck)),
    "agents.list": vi.fn<BridgeHandler<"agents.list">>(() =>
      Promise.resolve({ agents: [], notice: null }),
    ),
    "agents.save": vi.fn<BridgeHandler<"agents.save">>(() =>
      Promise.resolve({ agents: [], saved: true }),
    ),
    "agents.remove": vi.fn<BridgeHandler<"agents.remove">>(() => Promise.resolve({ agents: [] })),
    "profiles.list": vi.fn<BridgeHandler<"profiles.list">>(() =>
      Promise.resolve({ profiles: [], used: [], gone: [], unsure: [], notice: null }),
    ),
    "profiles.save": vi.fn<BridgeHandler<"profiles.save">>(() =>
      Promise.resolve({ profile, skipped: [], projects: [] }),
    ),
    "profiles.remove": vi.fn<BridgeHandler<"profiles.remove">>(() =>
      Promise.resolve({ projects: [] }),
    ),
    "profiles.choose-folder": vi.fn<BridgeHandler<"profiles.choose-folder">>(() =>
      Promise.resolve({ outcome: "canceled" }),
    ),
    "profiles.status": vi.fn<BridgeHandler<"profiles.status">>(() =>
      Promise.resolve({ claude: { state: "same" }, codex: { state: "missing" } }),
    ),
    "profiles.limits": vi.fn<BridgeHandler<"profiles.limits">>(() =>
      Promise.resolve({ limits: null }),
    ),
    "profiles.environment": vi.fn<BridgeHandler<"profiles.environment">>(() =>
      Promise.resolve({ set: [], removed: [] }),
    ),
    "profiles.use": vi.fn<BridgeHandler<"profiles.use">>(() => Promise.resolve({})),
    "interface.load": vi.fn<BridgeHandler<"interface.load">>(() =>
      Promise.resolve({ state: defaultInterfaceState, notice: null }),
    ),
    "interface.save": vi.fn<BridgeHandler<"interface.save">>(() => Promise.resolve({})),
    "projects.list": vi.fn<BridgeHandler<"projects.list">>(() =>
      Promise.resolve({ projects: [], reading: false, notice: null, dropped: [] }),
    ),
    "projects.choose": vi.fn<BridgeHandler<"projects.choose">>(() =>
      Promise.resolve({ outcome: "canceled" }),
    ),
    "projects.drop": vi.fn<BridgeHandler<"projects.drop">>(() =>
      Promise.resolve({
        project: {
          id: terminalId,
          name: "alpha",
          parent: "folders",
          folder: "~/folders/app",
          missing: null,
          workspaces: [
            {
              key: "main",
              name: null,
              branch: "main",
              ahead: 0,
              behind: 0,
              changed: 0,
              outside: false,
              inside: null,
              folder: "",
            },
          ],
        },
      }),
    ),
    "projects.remove": vi.fn<BridgeHandler<"projects.remove">>(() =>
      Promise.resolve({ forgotWorkspaces: 0 }),
    ),
    "projects.move": vi.fn<BridgeHandler<"projects.move">>(() => Promise.resolve({})),
    "looks.list": vi.fn<BridgeHandler<"looks.list">>(() => Promise.resolve({ looks: [] })),
    "looks.save": vi.fn<BridgeHandler<"looks.save">>(() => Promise.resolve({ look })),
    "looks.choose-image": vi.fn<BridgeHandler<"looks.choose-image">>(() =>
      Promise.resolve({ outcome: "canceled" }),
    ),
    "looks.clear-image": vi.fn<BridgeHandler<"looks.clear-image">>(() => Promise.resolve({ look })),
    "workspaces.prepare": vi.fn<BridgeHandler<"workspaces.prepare">>(() =>
      Promise.resolve({
        name: "swift-comet",
        start: { kind: "local", branch: "main" },
        branches: [],
      }),
    ),
    "workspaces.create": vi.fn<BridgeHandler<"workspaces.create">>(() =>
      Promise.resolve({
        workspace: {
          key: terminalId,
          name: "swift-comet",
          branch: "swift-comet",
          ahead: null,
          behind: null,
          changed: null,
          outside: false,
          inside: null,
          folder: "",
        },
      }),
    ),
    "workspaces.cancel": vi.fn<BridgeHandler<"workspaces.cancel">>(() =>
      Promise.resolve({ canceled: true }),
    ),
    "workspaces.inspect": vi.fn<BridgeHandler<"workspaces.inspect">>(() =>
      Promise.resolve({
        branch: "swift-comet",
        files: [],
        moreFiles: 0,
        repositories: 0,
        repositoryPaths: [],
        unfinished: false,
        hidden: 0,
        submodules: "none",
        boundary: { kind: "clear" },
        commits: { kind: "no-remote" },
        sessions: 0,
        locked: false,
        fingerprint: "a".repeat(64),
      }),
    ),
    "workspaces.archive": vi.fn<BridgeHandler<"workspaces.archive">>(() =>
      Promise.resolve({ leftover: null }),
    ),
    "sessions.resumable": vi.fn<BridgeHandler<"sessions.resumable">>(() =>
      Promise.resolve({ resumable: false, unconfirmed: null }),
    ),
    "sessions.closing": vi.fn<BridgeHandler<"sessions.closing">>(() =>
      Promise.resolve({ midTask: false, unseen: false, processes: 0 }),
    ),
    "changes.list": vi.fn<BridgeHandler<"changes.list">>(() =>
      Promise.resolve({
        branch: "main",
        settledHead: null,
        base: null,
        ahead: null,
        behind: null,
        conflict: null,
        commits: null,
        changes: { kind: "files", files: [], more: 0, longPaths: 0, untrackedLeftOut: false },
      }),
    ),
    "changes.file": vi.fn<BridgeHandler<"changes.file">>(() =>
      Promise.resolve({ kind: "text", original: "", modified: "" }),
    ),
    "files.list": vi.fn<BridgeHandler<"files.list">>(() => Promise.resolve({ folders: [] })),
    "files.read": vi.fn<BridgeHandler<"files.read">>(() => Promise.resolve({ kind: "gone" })),
    "files.find": vi.fn<BridgeHandler<"files.find">>(() =>
      Promise.resolve({ kind: "found", paths: [] }),
    ),
    "pullRequest.read": vi.fn<BridgeHandler<"pullRequest.read">>(() =>
      Promise.resolve({ kind: "absent", reason: "none" }),
    ),
    "pullRequest.log": vi.fn<BridgeHandler<"pullRequest.log">>(() =>
      Promise.resolve({ kind: "empty" }),
    ),
    "processes.list": vi.fn<BridgeHandler<"processes.list">>(() =>
      Promise.resolve({ at: 1, rows: [], more: [] }),
    ),
    "processes.stop": vi.fn<BridgeHandler<"processes.stop">>(() => Promise.resolve({})),
    "workspaces.copy-branch": vi.fn<BridgeHandler<"workspaces.copy-branch">>(() =>
      Promise.resolve({}),
    ),
    "inbox.dismiss": vi.fn<BridgeHandler<"inbox.dismiss">>(() => Promise.resolve({})),
    "links.open": vi.fn<BridgeHandler<"links.open">>(() => Promise.resolve({})),
    "window.frame": vi.fn<BridgeHandler<"window.frame">>(() =>
      Promise.resolve({ frame: "inset", fullScreen: false, zoom: 1 }),
    ),
    "window.zoom": vi.fn<BridgeHandler<"window.zoom">>(() => Promise.resolve({})),
    "watch.start": vi.fn<BridgeHandler<"watch.start">>(() => Promise.resolve({ live: [] })),
    "deck.prepare": vi.fn<BridgeHandler<"deck.prepare">>(() =>
      Promise.resolve({ folder: "~/.satellite/deck" }),
    ),
    "deck.reveal": vi.fn<BridgeHandler<"deck.reveal">>(() => Promise.resolve({})),
    "extensions.list": vi.fn<BridgeHandler<"extensions.list">>(() =>
      Promise.resolve({ extensions: [], notice: null }),
    ),
    "extensions.add-folder": vi.fn<BridgeHandler<"extensions.add-folder">>(() =>
      Promise.resolve({ extensions: [], added: false, asks: null }),
    ),
    "extensions.add-github": vi.fn<BridgeHandler<"extensions.add-github">>(() =>
      Promise.resolve({ extensions: [], asks: null }),
    ),
    "extensions.check-updates": vi.fn<BridgeHandler<"extensions.check-updates">>(() =>
      Promise.resolve({ updates: [] }),
    ),
    "extensions.update": vi.fn<BridgeHandler<"extensions.update">>(() =>
      Promise.resolve({ extensions: [], asks: null }),
    ),
    "extensions.project-data": vi.fn<BridgeHandler<"extensions.project-data">>(() =>
      Promise.resolve({ held: false }),
    ),
    "extensions.set-on": vi.fn<BridgeHandler<"extensions.set-on">>(() =>
      Promise.resolve({ extensions: [] }),
    ),
    "extensions.move": vi.fn<BridgeHandler<"extensions.move">>(() =>
      Promise.resolve({ extensions: [] }),
    ),
    "extensions.remove": vi.fn<BridgeHandler<"extensions.remove">>(() =>
      Promise.resolve({ extensions: [] }),
    ),
    "extensions.reload": vi.fn<BridgeHandler<"extensions.reload">>(() =>
      Promise.resolve({ extensions: [] }),
    ),
    "extensions.reveal": vi.fn<BridgeHandler<"extensions.reveal">>(() => Promise.resolve({})),
    "extensions.watch": vi.fn<BridgeHandler<"extensions.watch">>(() => Promise.resolve({})),
    "extensions.views-hidden": vi.fn<BridgeHandler<"extensions.views-hidden">>(() =>
      Promise.resolve({}),
    ),
    "extensions.store-read": vi.fn<BridgeHandler<"extensions.store-read">>(() =>
      Promise.resolve({ text: null }),
    ),
    "extensions.store-write": vi.fn<BridgeHandler<"extensions.store-write">>(() =>
      Promise.resolve({}),
    ),
    "extensions.store-list": vi.fn<BridgeHandler<"extensions.store-list">>(() =>
      Promise.resolve({ names: [] }),
    ),
    "extensions.store-remove": vi.fn<BridgeHandler<"extensions.store-remove">>(() =>
      Promise.resolve({}),
    ),
    "extensions.helper-send": vi.fn<BridgeHandler<"extensions.helper-send">>(() =>
      Promise.resolve({}),
    ),
    "extensions.helper-restart": vi.fn<BridgeHandler<"extensions.helper-restart">>(() =>
      Promise.resolve({}),
    ),
    "updates.state": vi.fn<BridgeHandler<"updates.state">>(() =>
      Promise.resolve({ phase: "unavailable" }),
    ),
    "updates.check": vi.fn<BridgeHandler<"updates.check">>(() => Promise.resolve({})),
    "updates.restart": vi.fn<BridgeHandler<"updates.restart">>(() => Promise.resolve({})),
    "cloud.state": vi.fn<BridgeHandler<"cloud.state">>(() =>
      Promise.resolve({
        ...{ account: { state: "reading" }, base: { state: "closed" }, web: { state: "closed" } },
        ...{ copies: { read: false, problem: null, list: [] }, working: null, problem: null },
      }),
    ),
    "cloud.connect": vi.fn<BridgeHandler<"cloud.connect">>(() => Promise.resolve({})),
    "cloud.cancel": vi.fn<BridgeHandler<"cloud.cancel">>(() => Promise.resolve({})),
    "cloud.sign-out": vi.fn<BridgeHandler<"cloud.sign-out">>(() => Promise.resolve({})),
    "cloud.processes": vi.fn<BridgeHandler<"cloud.processes">>(() =>
      Promise.resolve({ at: 1, rows: [], more: [] }),
    ),
    "cloud.stop-process": vi.fn<BridgeHandler<"cloud.stop-process">>(() => Promise.resolve({})),
    "cloud.team": vi.fn<BridgeHandler<"cloud.team">>(() => Promise.resolve({})),
    "cloud.clone": vi.fn<BridgeHandler<"cloud.clone">>(() =>
      Promise.resolve({ outcome: "canceled" }),
    ),
    "cloud.clone-cancel": vi.fn<BridgeHandler<"cloud.clone-cancel">>(() => Promise.resolve({})),
    "cloud.base": vi.fn<BridgeHandler<"cloud.base">>(() => Promise.resolve({})),
    "cloud.repository": vi.fn<BridgeHandler<"cloud.repository">>(() =>
      Promise.resolve({ repository: null }),
    ),
    "cloud.add-deck": vi.fn<BridgeHandler<"cloud.add-deck">>(() =>
      Promise.resolve({ id: terminalId }),
    ),
    "cloud.add": vi.fn<BridgeHandler<"cloud.add">>(() =>
      Promise.resolve({ id: "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11" }),
    ),
    "cloud.act": vi.fn<BridgeHandler<"cloud.act">>(() => Promise.resolve({})),
    "cloud.tune": vi.fn<BridgeHandler<"cloud.tune">>(() => Promise.resolve({})),
    "cloud.setup": vi.fn<BridgeHandler<"cloud.setup">>(() => Promise.resolve({})),
    "cloud.variables": vi.fn<BridgeHandler<"cloud.variables">>(() => Promise.resolve({})),
    "cloud.end": vi.fn<BridgeHandler<"cloud.end">>(() => Promise.resolve({})),
    "cloud.deploy": vi.fn<BridgeHandler<"cloud.deploy">>(() => Promise.resolve({})),
    "cloud.agent": vi.fn<BridgeHandler<"cloud.agent">>(() => Promise.resolve({})),
    "terminal.start": vi.fn<BridgeHandler<"terminal.start">>(() =>
      Promise.resolve({ windowsPty: null, driven: false }),
    ),
    "terminal.write": vi.fn<BridgeHandler<"terminal.write">>(() => Promise.resolve({})),
    "terminal.resize": vi.fn<BridgeHandler<"terminal.resize">>(() => Promise.resolve({})),
    "terminal.close": vi.fn<BridgeHandler<"terminal.close">>(() => Promise.resolve({})),
    "terminal.ack": vi.fn<BridgeHandler<"terminal.ack">>(() => Promise.resolve({})),
  } satisfies BridgeHandlers;
  return handlers;
}

const owner: BridgeOwner = {
  id: 1,
  emit: () => undefined,
  onGone: () => undefined,
};

function noHandlerRan(handlers: ReturnType<typeof spies>): void {
  for (const handler of Object.values(handlers)) expect(handler).not.toHaveBeenCalled();
}

const noContext = { project: null, workspace: null };

describe("createBridgeRouter", () => {
  it("refuses a request with a wrong shape before any handler runs", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const payloads = [
      { id: terminalId, cols: "wide", rows: 24 },
      { id: terminalId, cols: 80 },
      { id: terminalId, cols: 80, rows: 24, shell: "sh" },
    ];
    for (const payload of payloads) {
      const result = await route("terminal.resize", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    noHandlerRan(handlers);
  });

  it("refuses unknown channels including prototype keys", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    for (const channel of ["nope", "__proto__", "constructor", "toString"]) {
      const result = await route(channel, {}, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "unknown-channel" } });
    }
    noHandlerRan(handlers);
  });

  it("refuses a channel that is not a string", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    for (const channel of [42, null]) {
      const result = await route(channel, {}, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "unknown-channel" } });
    }
    noHandlerRan(handlers);
  });

  it("refuses extension store requests that name no real extension, project or bounded text", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const attacks: [string, unknown][] = [
      ["extensions.store-read", { id: "../acme", project: null, name: "a.md" }],
      ["extensions.store-read", { id: "acme.notes", project: "../shared", name: "a.md" }],
      ["extensions.store-read", { id: "acme.notes", project: null, name: "a".repeat(65) }],
      [
        "extensions.store-write",
        { id: "acme.notes", project: null, name: "a.md", text: "x".repeat(1_048_577) },
      ],
      ["extensions.store-list", { id: "acme.notes" }],
      ["extensions.store-remove", { id: "acme.notes", project: null, name: "a.md", path: "/x" }],
      ["extensions.move", { id: "acme.notes", by: 2 }],
      ["extensions.watch", { ids: ["acme.notes", "Acme"], context: noContext }],
      ["extensions.helper-send", { id: "acme.notes", text: "a".repeat(1_048_577) }],
      ["extensions.add-github", { repository: "-acme/notes", tag: null }],
      ["extensions.add-github", { repository: "acme/notes", tag: "-p" }],
      ["extensions.add-github", { repository: "acme/..", tag: null }],
      ["extensions.check-updates", { id: "Acme" }],
      ["extensions.update", { id: "../acme" }],
      ["extensions.project-data", { projectId: "../shared" }],
    ];
    for (const [channel, payload] of attacks) {
      const result = await route(channel, payload, owner);
      expect(result, channel).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    noHandlerRan(handlers);
  });

  it("refuses a Deck request that carries anything, a folder above all", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    for (const channel of ["deck.prepare", "deck.reveal"]) {
      const result = await route(channel, { folder: "/etc" }, owner);
      expect(result, channel).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    noHandlerRan(handlers);
    expect(await route("deck.prepare", {}, owner)).toEqual({
      ok: true,
      value: { folder: "~/.satellite/deck" },
    });
  });

  it("refuses terminal data over the size limit", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const result = await route(
      "terminal.write",
      { id: terminalId, data: "x".repeat(65537) },
      owner,
    );
    expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    noHandlerRan(handlers);
  });

  it("refuses a link that is too long or carries more than its address", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const long = `https://example.com/${"a".repeat(2048 - 20 + 1)}`;
    expect(long).toHaveLength(2049);
    for (const payload of [
      { url: long },
      { url: "https://example.com/", target: "_blank" },
      { url: "" },
      {},
    ]) {
      const result = await route("links.open", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    noHandlerRan(handlers);
  });

  it("copies a branch name only by its workspace, refusing text, names and paths", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const workspace = { projectId: terminalId, workspace: "main" };
    for (const payload of [
      {},
      { text: "rm -rf" },
      { workspace, text: "rm -rf" },
      { workspace, branch: "main" },
      { workspace: { ...workspace, workspace: "../x" } },
      { workspace: { ...workspace, path: "/Users/<name>/repo" } },
    ]) {
      const result = await route("workspaces.copy-branch", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    noHandlerRan(handlers);
  });

  it("refuses a terminal id that is not a uuid", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const result = await route("terminal.close", { id: "../../etc" }, owner);
    expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    noHandlerRan(handlers);
  });

  it("refuses a start that names a program, arguments or a folder", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const valid = {
      id: terminalId,
      program: "claude",
      workspace: { projectId: terminalId, workspace: "main" },
      resume: false,
      cols: 80,
      rows: 24,
    };
    const payloads = [
      { ...valid, program: "bash" },
      { ...valid, args: ["-c", "id"] },
      { ...valid, cwd: "/Users/<name>/repo" },
      { ...valid, workspace: undefined },
      { ...valid, workspace: { projectId: terminalId, workspace: "../x" } },
      { ...valid, resume: undefined },
      { ...valid, firstMessage: "purge" },
      { ...valid, firstMessage: "--help" },
      { ...valid, firstMessage: "two\0words" },
      { ...valid, firstMessage: `a ${"b".repeat(8000)}` },
      { ...valid, firstMessage: ["fix", "it"] },
    ];
    for (const payload of payloads) {
      const result = await route("terminal.start", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    const shell = {
      id: terminalId,
      program: "shell",
      workspace: { projectId: terminalId, workspace: "main" },
      cols: 80,
      rows: 24,
    };
    const extras = [
      { resume: false },
      { firstMessage: "two words" },
      { command: "/bin/sh" },
      { args: ["-c", "id"] },
      { cwd: "/" },
      { env: { PATH: "/" } },
      { workspace: undefined },
    ];
    for (const extra of extras) {
      const result = await route("terminal.start", { ...shell, ...extra }, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    const codex = { ...shell, program: "codex", resume: false };
    const codexExtras = [
      { resume: undefined },
      { resume: "--last" },
      { firstMessage: "two\0words" },
      { firstMessage: ["two", "words"] },
      { sessionId: terminalId },
      { config: "sandbox_mode=danger-full-access" },
      { args: ["--yolo"] },
      { command: "/bin/sh" },
      { cwd: "/" },
      { env: { PATH: "/" } },
      { program: "codex-nightly" },
      { program: ["codex"] },
    ];
    const grok = { ...codex, program: "grok" };
    for (const extra of [...codexExtras, { program: "grok-build" }, { leader: true }]) {
      for (const start of [codex, grok]) {
        const result = await route("terminal.start", { ...start, ...extra }, owner);
        expect(result, JSON.stringify(extra)).toMatchObject({
          ok: false,
          error: { code: "invalid-request" },
        });
      }
    }
    const custom = { ...codex, program: "custom", agent: `custom:${terminalId}` };
    const customExtras = [
      { agent: undefined },
      { agent: "claude" },
      { agent: terminalId },
      { agent: "custom:mine" },
      { agent: `custom:${terminalId}\n` },
      { agent: `x custom:${terminalId}` },
      { agent: [`custom:${terminalId}`] },
      { resume: undefined },
      { start: ["/bin/sh"] },
      { command: "/bin/sh" },
      { args: ["-c", "id"] },
      { cwd: "/" },
      { env: { PATH: "/" } },
      { firstMessage: "two\0words" },
    ];
    for (const extra of customExtras) {
      const result = await route("terminal.start", { ...custom, ...extra }, owner);
      expect(result, JSON.stringify(extra)).toMatchObject({
        ok: false,
        error: { code: "invalid-request" },
      });
    }
    noHandlerRan(handlers);
    expect(await route("terminal.start", custom, owner)).toMatchObject({ ok: true });
    expect(handlers["terminal.start"]).toHaveBeenCalledWith(custom, owner);
    expect(await route("terminal.start", codex, owner)).toMatchObject({ ok: true });
    expect(handlers["terminal.start"]).toHaveBeenCalledWith(codex, owner);
    expect(await route("terminal.start", grok, owner)).toMatchObject({ ok: true });
    expect(handlers["terminal.start"]).toHaveBeenCalledWith(grok, owner);
    expect(await route("terminal.start", valid, owner)).toMatchObject({ ok: true });
    expect(handlers["terminal.start"]).toHaveBeenCalledWith(valid, owner);
    expect(await route("terminal.start", shell, owner)).toMatchObject({ ok: true });
    expect(handlers["terminal.start"]).toHaveBeenCalledWith(shell, owner);
  });

  it("takes a custom agent only as bounded text, with no arguments, confirmation or made up id", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const agent = { id: null, name: "Mine", start: "agent", message: null, resume: null };
    const extras = [
      { id: "claude" },
      { id: "custom:mine" },
      { id: undefined },
      { name: "" },
      { name: "x".repeat(41) },
      { start: "" },
      { start: "x".repeat(1001) },
      { start: ["agent"] },
      { start: null },
      { message: "" },
      { resume: ["agent"] },
      { confirmed: true },
      { env: { PATH: "/" } },
    ];
    for (const extra of extras) {
      const result = await route("agents.save", { ...agent, ...extra }, owner);
      expect(result, JSON.stringify(extra)).toMatchObject({
        ok: false,
        error: { code: "invalid-request" },
      });
    }
    for (const id of ["claude", "custom:mine", "../agents", null]) {
      expect(await route("agents.remove", { id }, owner)).toMatchObject({
        ok: false,
        error: { code: "invalid-request" },
      });
    }
    noHandlerRan(handlers);
    expect(await route("agents.save", agent, owner)).toMatchObject({ ok: true });
  });

  it("refuses profile requests that are too long, carry extra keys or send a path with a sign-in", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const own = { choice: "own", copy: false };
    const save = {
      id: null,
      name: "Work",
      hue: "sky",
      parts: { claude: own, codex: own },
    };
    const saves = [
      { name: "x".repeat(41) },
      { name: "" },
      { name: "   " },
      { name: "Wo\u0000rk" },
      { name: "Work\n" },
      { path: "/Users/<name>/profile" },
      { parts: { claude: own, codex: own, gh: own } },
      { parts: { claude: { choice: "own", copy: false, folder: "/" }, codex: own } },
      { commits: null },
    ];
    for (const extra of saves) {
      const result = await route("profiles.save", { ...save, ...extra }, owner);
      expect(result, JSON.stringify(extra)).toMatchObject({
        ok: false,
        error: { code: "invalid-request" },
      });
    }
    const start = {
      id: terminalId,
      program: "sign-in",
      profile: terminalId,
      tool: "codex",
      cols: 80,
      rows: 24,
    };
    for (const extra of [
      { workspace: { projectId: terminalId, workspace: "main" } },
      { tool: "gh" },
    ]) {
      expect(await route("terminal.start", { ...start, ...extra }, owner)).toMatchObject({
        ok: false,
        error: { code: "invalid-request" },
      });
    }
    noHandlerRan(handlers);
    expect(await route("profiles.save", save, owner)).toMatchObject({ ok: true });
    expect(await route("terminal.start", start, owner)).toMatchObject({ ok: true });
  });

  it("refuses a project id that is not a uuid", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const payloads = [
      { projectId: "../../etc" },
      { projectId: "/Users/<name>/repo" },
      { projectId: terminalId.toUpperCase().replace("6F1C", "ZZZZ") },
      { projectId: terminalId, path: "/Users/<name>/repo" },
      {},
    ];
    for (const payload of payloads) {
      const result = await route("projects.remove", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    for (const channel of ["projects.choose", "projects.list"]) {
      const result = await route(channel, { path: "/Users/<name>/repo" }, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    noHandlerRan(handlers);
  });

  it("takes a look only as a project id, a known hue and a bounded seed, never a path", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const saves = [
      { projectId: terminalId, hue: "red", seed: 0 },
      { projectId: terminalId, hue: "sky", seed: -1 },
      { projectId: terminalId, hue: "sky", seed: 1.5 },
      { projectId: terminalId, hue: "sky", seed: 1_000_001 },
      { projectId: terminalId, hue: "sky", seed: 0, image: "iVBORw0KGgo=" },
      { projectId: terminalId, hue: "sky", seed: 0, path: "/Users/<name>/logo.png" },
      { projectId: "../../etc", hue: "sky", seed: 0 },
    ];
    for (const payload of saves) {
      const result = await route("looks.save", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    for (const channel of ["looks.choose-image", "looks.clear-image"]) {
      for (const payload of [
        { projectId: terminalId, path: "/Users/<name>/logo.png" },
        { projectId: "/Users/<name>/repo" },
        {},
      ]) {
        const result = await route(channel, payload, owner);
        expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
      }
    }
    const listed = await route("looks.list", { projectId: terminalId }, owner);
    expect(listed).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    noHandlerRan(handlers);
    const valid = { projectId: terminalId, hue: "rose", seed: 6 };
    expect(await route("looks.save", valid, owner)).toMatchObject({ ok: true });
    expect(handlers["looks.save"]).toHaveBeenCalledWith(valid, owner);
  });

  it("moves a project only by two uuids, refusing paths and extra fields", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const payloads = [
      { projectId: "../../etc", before: null },
      { projectId: terminalId, before: "/Users/<name>/repo" },
      { projectId: terminalId, before: null, path: "/Users/<name>/repo" },
      { projectId: terminalId },
    ];
    for (const payload of payloads) {
      const result = await route("projects.move", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    noHandlerRan(handlers);
    for (const before of [null, terminalId]) {
      const valid = { projectId: terminalId, before };
      expect(await route("projects.move", valid, owner)).toMatchObject({ ok: true });
      expect(handlers["projects.move"]).toHaveBeenCalledWith(valid, owner);
    }
  });

  it("refuses workspace names that are not branches or that leave the folder", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const valid = {
      operationId: terminalId,
      projectId: terminalId,
      name: "fix-login",
      start: { kind: "default" },
    };
    const payloads = [
      ...["../x", "a/b", "-x", "Fix", "con", "a".repeat(49), ""].map((name) => ({
        ...valid,
        name,
      })),
      { ...valid, start: { kind: "ref", ref: "refs/heads/a..b" } },
      { ...valid, start: { kind: "ref", ref: "HEAD" } },
      { ...valid, start: { kind: "ref", ref: "--upload-pack=x" } },
      { ...valid, operationId: "not-a-uuid" },
      { ...valid, extra: true },
      { ...valid, start: { kind: "default", ref: "refs/heads/main" } },
    ];
    for (const payload of payloads) {
      const result = await route("workspaces.create", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    for (const payload of [{ projectId: "../x" }, { projectId: terminalId, path: "/tmp" }]) {
      const result = await route("workspaces.prepare", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    noHandlerRan(handlers);
    const accepted = await route(
      "workspaces.create",
      { ...valid, start: { kind: "ref", ref: "refs/remotes/origin/release" } },
      owner,
    );
    expect(accepted).toMatchObject({ ok: true });
  });

  it("refuses to archive the main workspace or without a fingerprint", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const valid = { projectId: terminalId, workspaceId: terminalId, fingerprint: "0".repeat(64) };
    const payloads = [
      { ...valid, workspaceId: "main" },
      { ...valid, fingerprint: "0".repeat(63) },
      { ...valid, fingerprint: "A".repeat(64) },
      { projectId: terminalId, workspaceId: terminalId },
      { ...valid, path: "/Users/<name>/repo" },
      { ...valid, projectId: "../x" },
    ];
    for (const payload of payloads) {
      const result = await route("workspaces.archive", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    for (const payload of [
      { projectId: terminalId, workspaceId: "main" },
      { projectId: terminalId, workspaceId: terminalId, fingerprint: "0".repeat(64) },
    ]) {
      const result = await route("workspaces.inspect", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    noHandlerRan(handlers);
    expect(await route("workspaces.archive", valid, owner)).toMatchObject({ ok: true });
  });

  it("refuses a cancel that names anything but two ids", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const valid = { operationId: terminalId, projectId: terminalId };
    for (const payload of [
      { operationId: terminalId },
      { ...valid, operationId: "main" },
      { ...valid, projectId: "../x" },
      { ...valid, workspaceId: terminalId },
    ]) {
      const result = await route("workspaces.cancel", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    noHandlerRan(handlers);
    expect(await route("workspaces.cancel", valid, owner)).toMatchObject({ ok: true });
  });

  it("refuses a dropped path that is empty or too long", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    for (const path of ["", "/".repeat(4097), 42]) {
      const result = await route("projects.drop", { path }, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    noHandlerRan(handlers);
  });

  it("refuses an ack that is not a positive count within one output event", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const payloads = [
      { id: terminalId, chars: 0 },
      { id: terminalId, chars: -5 },
      { id: terminalId, chars: 1.5 },
      { id: terminalId, chars: 65537 },
      { id: terminalId, chars: "10" },
      { id: terminalId, chars: 10, extra: true },
    ];
    for (const payload of payloads) {
      const result = await route("terminal.ack", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    noHandlerRan(handlers);
  });

  it("refuses a dismissal naming anything but one session id or one workspace", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const workspace = { projectId: terminalId, workspace: "main" };
    const payloads = [
      {},
      { session: "alpha" },
      { session: terminalId, pullRequest: workspace },
      { session: terminalId, extra: true },
      { pullRequest: { ...workspace, workspace: "../x" } },
      { pullRequest: { ...workspace, folder: "/tmp" } },
    ];
    for (const payload of payloads) {
      const result = await route("inbox.dismiss", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    noHandlerRan(handlers);
    expect(await route("inbox.dismiss", { pullRequest: workspace }, owner)).toMatchObject({
      ok: true,
    });
  });

  it("refuses interface state out of bounds", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const columns = defaultInterfaceState.columns;
    const states = [
      { ...defaultInterfaceState, columns: { ...columns, left: 199 } },
      { ...defaultInterfaceState, columns: { ...columns, left: 361 } },
      { ...defaultInterfaceState, columns: { ...columns, right: 641 } },
      { ...defaultInterfaceState, theme: "sepia" },
      { ...defaultInterfaceState, selected: { projectId: terminalId, workspace: "other" } },
      { ...defaultInterfaceState, extra: true },
      { ...defaultInterfaceState, notifications: "yes" },
      { ...defaultInterfaceState, guideSeen: "yes" },
      { selected: null, columns, theme: "system" },
    ];
    for (const state of states) {
      const result = await route("interface.save", { state }, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    noHandlerRan(handlers);
  });

  it("refuses saved tabs out of bounds", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const entry = { projectId: terminalId, workspace: "main", paths: ["a.ts"], active: 0 };
    const many = Array.from({ length: 51 }, () => ({ ...entry, workspace: randomUUID() }));
    const files = [
      [{ ...entry, paths: Array.from({ length: 13 }, (_, at) => `f${String(at)}`) }],
      [{ ...entry, active: 1 }],
      [{ ...entry, paths: ["a.ts", "a.ts"] }],
      [entry, entry],
      [{ ...entry, paths: ["a".repeat(4097)] }],
      [{ ...entry, extra: true }],
      many,
    ];
    for (const kept of files) {
      const state = { ...defaultInterfaceState, files: kept };
      const result = await route("interface.save", { state }, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    noHandlerRan(handlers);
  });

  it("refuses a selection with a workspace that is neither main nor a uuid", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    for (const workspace of ["main", terminalId]) {
      const state = { ...defaultInterfaceState, selected: { projectId: terminalId, workspace } };
      expect(await route("interface.save", { state }, owner)).toEqual({ ok: true, value: {} });
    }
    for (const workspace of ["Main", "fix-login", "", "../x", `${terminalId}x`, 1]) {
      const state = { ...defaultInterfaceState, selected: { projectId: terminalId, workspace } };
      const result = await route("interface.save", { state }, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    expect(handlers["interface.save"]).toHaveBeenCalledTimes(2);
  });

  it("refuses a changes request whose base is not a plain branch name", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const workspace = { projectId: terminalId, workspace: "main" };
    const bases = ["-x", "a..b", "refs/heads/x y", "a".repeat(256), 7, ""];
    for (const base of bases) {
      const list = await route("changes.list", { workspace, view: "branch", base }, owner);
      const file = await route(
        "changes.file",
        { workspace, view: "branch", path: "a.txt", base },
        owner,
      );
      expect(list).toMatchObject({ ok: false, error: { code: "invalid-request" } });
      expect(file).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    noHandlerRan(handlers);
  });

  it("refuses a changes request that names a view, a path or a field of its own", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const workspace = { projectId: terminalId, workspace: "main" };
    const lists = [
      { workspace, view: "staged" },
      { workspace, view: "branch", args: ["--output=/tmp/x"] },
      { view: "uncommitted" },
      { workspace: { ...workspace, workspace: "../main" }, view: "branch" },
      { workspace, view: 1 },
    ];
    for (const payload of lists) {
      const result = await route("changes.list", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    const files = [
      { workspace, view: "branch", path: "" },
      { workspace, view: "branch", path: "a".repeat(4097) },
      { workspace, view: "branch", path: "a.txt", oid: "a".repeat(40) },
      { workspace, view: "branch", path: ["a.txt"] },
      { workspace, path: "a.txt" },
    ];
    for (const payload of files) {
      const result = await route("changes.file", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    noHandlerRan(handlers);
    const path = "a".repeat(4096);
    expect(await route("changes.file", { workspace, view: "uncommitted", path }, owner)).toEqual({
      ok: true,
      value: { kind: "text", original: "", modified: "" },
    });
  });

  it("refuses a pull request request that names more, other or longer than the contract allows", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const workspace = { projectId: terminalId, workspace: "main" };
    const reads = [
      { workspace, detail: "true" },
      { workspace },
      { workspace, detail: false, host: "github.com" },
      { workspace, detail: false, url: "https://github.com/o/r/pull/1" },
      { workspace: { ...workspace, workspace: "../main" }, detail: false },
      { detail: true },
    ];
    for (const payload of reads) {
      const result = await route("pullRequest.read", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    const logs = [
      { workspace, job: "12a" },
      { workspace, job: "1".repeat(21) },
      { workspace, job: "-R" },
      { workspace, job: "" },
      { workspace, job: 12 },
      { workspace, job: "12", repo: "o/r" },
      { workspace: { ...workspace, workspace: "../main" }, job: "12" },
    ];
    for (const payload of logs) {
      const result = await route("pullRequest.log", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    noHandlerRan(handlers);
    expect(await route("pullRequest.read", { workspace, detail: true }, owner)).toMatchObject({
      ok: true,
    });
    expect(await route("pullRequest.log", { workspace, job: "1".repeat(20) }, owner)).toMatchObject(
      { ok: true },
    );
  });

  it("refuses processes.stop with a process id of 1, a fraction, a missing start or a field of the page's own", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const stops = [
      { pid: 1, started: 1_000 },
      { pid: 0, started: 1_000 },
      { pid: -5, started: 1_000 },
      { pid: 4201.5, started: 1_000 },
      { pid: 4_294_967_296, started: 1_000 },
      { pid: "4201", started: 1_000 },
      { pid: 4201 },
      { pid: 4201, started: 0 },
      { pid: 4201, started: 1_000.5 },
      { pid: 4201, started: 1_000, signal: "SIGKILL" },
      { pid: 4201, started: 1_000, group: true },
      { started: 1_000 },
      {},
    ];
    for (const payload of stops) {
      const result = await route("processes.stop", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    noHandlerRan(handlers);
    expect(await route("processes.stop", { pid: 2, started: 1_000 }, owner)).toEqual({
      ok: true,
      value: {},
    });
  });

  it("refuses processes.list with any field", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    for (const payload of [{ workspace: "main" }, { all: true }, [], "list"]) {
      const result = await route("processes.list", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    noHandlerRan(handlers);
    expect(await route("processes.list", {}, owner)).toMatchObject({ ok: true });
  });

  it("refuses a copy's processes without one copy's UUID and nothing more", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const copy = "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11";
    for (const named of [{}, { copy: "../base" }, { copy, all: true }]) {
      const refused = { ok: false, error: { code: "invalid-request" } };
      expect(await route("cloud.processes", named, owner)).toMatchObject(refused);
      const stop = { ...named, pid: 4201, started: 1_000 };
      expect(await route("cloud.stop-process", stop, owner)).toMatchObject(refused);
    }
    noHandlerRan(handlers);
  });

  it("refuses a copy's settings that are empty, malformed, too long or named for the shell", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const copy = "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11";
    const one = { name: "LOG_LEVEL", value: "debug" };
    const run = { madeAt: 1, since: 1 };
    const listed = { kind: "listed", hosts: [] };
    const held = { seenVariables: "0".repeat(64), run };
    const setup = { seenSetup: "", run };
    const attacks: [string, unknown][] = [
      ["cloud.tune", { copy }],
      ["cloud.tune", { copy: "../base", quiet: "30m" }],
      ["cloud.tune", { copy, network: { kind: "everywhere" }, seenNetwork: listed }],
      [
        "cloud.tune",
        { copy, network: { kind: "listed", hosts: ["https://acme.dev/x"] }, seenNetwork: listed },
      ],
      [
        "cloud.tune",
        { copy, network: { kind: "anywhere", hosts: ["acme.dev"] }, seenNetwork: listed },
      ],
      ["cloud.tune", { copy, network: listed }],
      ["cloud.tune", { copy, quiet: "30m", run: { madeAt: 1 } }],
      ["cloud.setup", { copy, setup: "x".repeat(setupChars + 1), ...setup }],
      ["cloud.setup", { copy, setup: "npm ci", ...setup, again: true }],
      ["cloud.setup", { copy, setup: "a\0b", ...setup }],
      ["cloud.setup", { copy, setup: "npm ci", run }],
      ["cloud.setup", { copy, setup: "npm ci", seenSetup: "" }],
      ["cloud.variables", { copy, variables: [one], run }],
      ["cloud.variables", { copy, variables: [one], seenVariables: "0".repeat(64) }],
      ["cloud.variables", { copy, variables: [one], ...held, seenVariables: "debug" }],
      ...[
        [one, one],
        [{ name: "PATH", value: "/tmp" }],
        [{ name: "OPTIND", value: "a[$(id)]" }],
        [{ name: "BASH_ENV", value: "/tmp/x" }],
        [{ name: "A-B", value: "" }],
        [{ name: "A", value: "one\ntwo" }],
      ].map((variables): [string, unknown] => ["cloud.variables", { copy, variables, ...held }]),
    ];
    for (const [channel, payload] of attacks) {
      const result = await route(channel, payload, owner);
      expect(result, JSON.stringify(payload)).toMatchObject({
        ok: false,
        error: { code: "invalid-request" },
      });
    }
    noHandlerRan(handlers);
    const kept = await route("cloud.variables", { copy, variables: [one], ...held }, owner);
    const tune = { copy, network: listed, seenNetwork: listed, run };
    expect(await route("cloud.tune", { ...tune, run: undefined }, owner)).toMatchObject({
      ok: false,
    });
    const tuned = await route("cloud.tune", tune, owner);
    expect(tuned).toMatchObject({ ok: true });
    expect(kept).toMatchObject({ ok: true });
  });

  it("refuses a files request that names more, longer or other than the contract allows", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const workspace = { projectId: terminalId, workspace: "main" };
    const lists = [
      { workspace, folders: Array.from({ length: 17 }, (_, at) => `d${String(at)}`) },
      { workspace, folders: [] },
      { workspace, folders: ["a".repeat(4097)] },
      { workspace, folders: [1] },
      { workspace, folders: "" },
      { workspace, folders: [""], follow: true },
      { workspace: { ...workspace, workspace: "../main" }, folders: [""] },
    ];
    for (const payload of lists) {
      const result = await route("files.list", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    const reads = [
      { workspace, path: "", known: null },
      { workspace, path: "a".repeat(4097), known: null },
      { workspace, path: "a.txt", known: {} },
      { workspace, path: "a.txt", known: "" },
      { workspace, path: "a.txt", known: "1".repeat(201) },
      { workspace, path: "a.txt" },
      { workspace, path: "a.txt", known: null, encoding: "latin1" },
      { workspace, path: ["a.txt"], known: null },
    ];
    for (const payload of reads) {
      const result = await route("files.read", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    const finds = [
      { workspace, query: "" },
      { workspace, query: "a".repeat(201) },
      { workspace, query: 1 },
      { workspace, query: "a", limit: 1000 },
      { query: "a" },
    ];
    for (const payload of finds) {
      const result = await route("files.find", payload, owner);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-request" } });
    }
    noHandlerRan(handlers);
    const folders = Array.from({ length: 16 }, (_, at) => `d${String(at)}`);
    expect(await route("files.list", { workspace, folders }, owner)).toMatchObject({ ok: true });
    expect(
      await route("files.read", { workspace, path: "a".repeat(4096), known: null }, owner),
    ).toMatchObject({ ok: true });
  });

  it("passes a valid request to its handler and returns its value", async () => {
    const handlers = spies();
    const route = createBridgeRouter(handlers);
    const request = { id: terminalId, cols: 120, rows: 40 };
    const result = await route("terminal.resize", request, owner);
    expect(result).toEqual({ ok: true, value: {} });
    expect(handlers["terminal.resize"]).toHaveBeenCalledWith(request, owner);
    expect(await route("tools.check", {}, owner)).toEqual({ ok: true, value: toolCheck });
    expect(await route("tools.check-codex", {}, owner)).toEqual({ ok: true, value: codexCheck });
    expect(await route("tools.check-grok", {}, owner)).toEqual({ ok: true, value: grokCheck });
  });

  it("turns a BridgeFailure into its code and message and any other error into failed without its stack", async () => {
    const handlers = spies();
    handlers["terminal.close"].mockRejectedValue(
      new BridgeFailure("not-found", "No such terminal."),
    );
    handlers["terminal.start"].mockRejectedValue(new Error("secret internals"));
    const route = createBridgeRouter(handlers);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await route("terminal.close", { id: terminalId }, owner)).toEqual({
      ok: false,
      error: { code: "not-found", message: "No such terminal." },
    });
    const failed = await route(
      "terminal.start",
      {
        id: terminalId,
        program: "claude",
        workspace: { projectId: terminalId, workspace: "main" },
        resume: false,
        cols: 80,
        rows: 24,
      },
      owner,
    );
    expect(failed).toEqual({
      ok: false,
      error: { code: "failed", message: "Something went wrong in Satellite. Try again." },
    });
    expect(JSON.stringify(failed)).not.toContain("secret internals");
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});
