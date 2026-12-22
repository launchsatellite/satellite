import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, realpath, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { bridgeEvents, type WorkspaceRef } from "../../shared/bridge-contract.ts";
import type { SavedAgent } from "../agents/saved-agents.ts";
import { createPageOwners } from "../bridge/page-owners.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import { endHeld, isGone } from "../platform/session-process.ts";
import { nameInCopy } from "../platform/saved-program.ts";
import { createTerminals, type Terminal, type Terminals } from "../platform/terminal-client.ts";
import { launchableClaude, launchableCodex, launchableGrok } from "../tools/tool-check.ts";
import type { HookListener } from "../sessions/hook-listener.ts";
import type { LastSessions } from "../sessions/last-sessions.ts";
import { ptyConnectBoundMs, treeKillBoundMs } from "../platform/process-tree.ts";
import type { Needing } from "../inbox/notices.ts";
import { emptyOverlay, type Overlay } from "../profiles/profile-environment.ts";
import type { StoredProfile } from "../profiles/profile-store.ts";
import { resolveTool } from "../platform/tools.ts";
import type { SessionEvent } from "../sessions/session-status.ts";
import {
  createTerminalSessions,
  exitGraceMs,
  failedResumeMs,
  hooksOffAfterMs,
  interruptQuietMs,
  outputGapMs,
  quitBoundMs,
  startWaitMs,
  writeCharsPerSecond,
  type CloudSessions,
} from "./terminal-sessions.ts";

const spawnPty = vi.fn<Terminals["start"]>();
const endTerminals = vi.fn<Terminals["end"]>();
vi.mock("../platform/windows-pty.ts", () => ({ windowsPty: () => null }));
vi.mock("../platform/session-process.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../platform/session-process.ts")>()),
  endHeld: vi.fn(() => Promise.resolve(false)),
  isGone: vi.fn(() => false),
}));
vi.mock("../tools/tool-check.ts", () => ({
  launchableClaude: vi.fn(() => Promise.resolve({ state: "ready", version: "2.1.78" })),
  launchableCodex: vi.fn(() => Promise.resolve({ state: "ready", version: "0.172.0" })),
  launchableGrok: vi.fn(() => Promise.resolve({ state: "ready", version: "2.0.13" })),
}));
vi.mock("../platform/user-shell.ts", () => ({
  userShell: () => Promise.resolve({ file: "/bin/zsh", args: ["-l"] }),
}));
vi.mock("../platform/tools.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../platform/tools.ts")>();
  return {
    ...actual,
    resolveTool: vi.fn(() => Promise.resolve({ file: "claude", args: ["--from-override"] })),
    childEnvironment: () => Promise.resolve({ PATH: "/usr/bin", CLAUDECODE: "1" }),
  };
});

const projectId = "0b9d6c1e-2f3a-4b5c-8d7e-9f0a1b2c3d4e";
const otherWorkspace = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const recorded = "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a";
const secret = "ab".repeat(32);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const main: WorkspaceRef = { projectId, workspace: "main" };
const other: WorkspaceRef = { projectId, workspace: otherWorkspace };
const size = { program: "claude", workspace: main, resume: false, cols: 80, rows: 24 } as const;

const codex = { ...size, program: "codex" } as const;
const grok = { ...size, program: "grok" } as const;
const shell = { program: "shell", workspace: main, cols: 80, rows: 24 } as const;
const work: StoredProfile = {
  id: recorded,
  name: "Work",
  hue: "sky",
  parts: { claude: "/profiles/work/claude", codex: "/profiles/work/codex" },
};
const workConsole = join("/profiles/work/claude", "anthropic");
const signIn = {
  program: "sign-in",
  profile: recorded,
  tool: "claude",
  cols: 80,
  rows: 12,
} as const;

function terminalId(index: number): string {
  return `6f1c2a7e-3b4d-4c5e-9f60-${index.toString().padStart(12, "0")}`;
}

function owners() {
  const sent = vi.fn<(page: object, event: string, payload: unknown) => void>();
  const pages = createPageOwners<object>(sent);
  const first = {};
  const second = {};
  return { pages, first, sent, mine: pages.ownerFor(first), theirs: pages.ownerFor(second) };
}

function fakeListener() {
  return {
    port: 4321,
    open: vi.fn<(launchId: string) => string>(() => secret),
    close: vi.fn<(launchId: string) => void>(),
    stop: vi.fn(() => Promise.resolve()),
  } satisfies HookListener;
}

function fakeLast(sessionId?: string) {
  return {
    get: vi.fn<LastSessions["get"]>(() => Promise.resolve(sessionId)),
    set: vi.fn<LastSessions["set"]>(() => Promise.resolve()),
    forget: vi.fn<LastSessions["forget"]>(() => Promise.resolve()),
    keepOnly: vi.fn<LastSessions["keepOnly"]>(() => Promise.resolve()),
    forgetProject: vi.fn<LastSessions["forgetProject"]>(() => Promise.resolve()),
    hold: vi.fn<LastSessions["hold"]>(() => Promise.resolve(true)),
    held: vi.fn<LastSessions["held"]>(() => Promise.resolve([])),
    release: vi.fn<LastSessions["release"]>(() => Promise.resolve()),
    flush: vi.fn<LastSessions["flush"]>(() => Promise.resolve()),
  } satisfies LastSessions;
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

const waitLong = { timeout: 5000 };

describe("createTerminalSessions", () => {
  let ptys: {
    pid: number;
    write: ReturnType<typeof vi.fn>;
    kill: ReturnType<typeof vi.fn<() => Promise<void>>>;
    launch: string;
    lose: () => void;
    exit: (exitCode: number, signal?: number) => void;
    print: (data: string) => void;
  }[];
  let home: string;
  let folders: Map<string, string>;

  const create = (
    options: {
      listener?: HookListener;
      last?: LastSessions;
      agents?: SavedAgent[];
      onNeeding?: (needing: readonly Needing[]) => void;
      profileOf?: (projectId: string) => Promise<StoredProfile | undefined>;
      profile?: StoredProfile;
      environment?: Overlay;
      cloud?: CloudSessions;
      foldersOf?: (projectId: string) => Promise<readonly { key: string; path: string }[]>;
    } = {},
  ) =>
    createTerminalSessions({
      home,
      folder: (ref) => {
        const folder = folders.get(ref.workspace);
        return folder === undefined
          ? Promise.reject(new Error("no such folder"))
          : Promise.resolve(folder);
      },
      environment: () => Promise.resolve(options.environment ?? emptyOverlay),
      ...(options.foldersOf === undefined ? {} : { foldersOf: options.foldersOf }),
      cloud: options.cloud ?? {
        isCopy: () => false,
        status: () => undefined,
        open: (copy) => Promise.resolve(["sandbox", "exec", copy]),
        openBase: () => Promise.reject(new Error("not asked")),
        heard: () => Promise.resolve(),
      },
      listener: Promise.resolve(options.listener),
      last: options.last ?? fakeLast(),
      agents: {
        get: (id) => Promise.resolve(options.agents?.find((agent) => agent.id === id)),
      },
      terminals: { start: spawnPty, end: endTerminals },
      onNeeding: options.onNeeding ?? vi.fn(),
      profiles: {
        profileOf: options.profileOf ?? (() => Promise.resolve(undefined)),
        profile: (id) => {
          const profile = options.profile ?? work;
          return profile.id === id
            ? Promise.resolve(profile)
            : Promise.reject(new BridgeFailure("not-found", "That profile is not in Satellite."));
        },
      },
    });

  beforeEach(async () => {
    ptys = [];
    home = await realpath(await mkdtemp(join(tmpdir(), "satellite-terminals-")));
    const base = await realpath(await mkdtemp(join(tmpdir(), "satellite-folders-")));
    folders = new Map([
      ["main", await mkdtemp(join(base, "main-"))],
      [otherWorkspace, await mkdtemp(join(base, "other-"))],
    ]);
    vi.mocked(isGone).mockReset().mockReturnValue(false);
    vi.mocked(endHeld).mockReset().mockResolvedValue(false);
    spawnPty.mockReset().mockImplementation((): Terminal => {
      const spies = { write: vi.fn(), kill: vi.fn(() => Promise.resolve()) };
      const fake: (typeof ptys)[number] = {
        ...spies,
        pid: 4101 + ptys.length,
        launch: terminalId(900 + ptys.length),
        lose: () => undefined,
        exit: (exitCode: number) => {
          expect(exitCode).toBeTypeOf("number");
        },
        print: () => undefined,
      };
      ptys.push(fake);
      const now = Date.now();
      return {
        launch: fake.launch,
        host: 4000,
        before: now,
        after: now,
        started: Promise.resolve(true),
        get pid() {
          return fake.pid;
        },
        resize: vi.fn(),
        ack: vi.fn(),
        onLost: (listener) => {
          fake.lose = listener;
        },
        onData: (listener: (data: string) => void) => {
          fake.print = listener;
        },
        onExit: (listener: (exitCode: number, signal: number | undefined) => void) => {
          fake.exit = (exitCode, signal) => {
            listener(exitCode, signal);
          };
        },
        ...spies,
      };
    });
  });

  it("starts claude in the workspace's folder with Satellite's arguments", async () => {
    const listener = fakeListener();
    const { handlers } = create({ listener });
    const { mine } = owners();
    await handlers["terminal.start"]({ id: terminalId(1), ...size, workspace: other }, mine);
    const launchId = listener.open.mock.calls[0]?.[0] ?? "";
    expect(launchId).toMatch(uuid);
    const settingsFile = join(home, "sessions", `${launchId}.json`);
    const options = spawnPty.mock.calls[0]?.[0];
    const { command, args } = options ?? {};
    expect(command).toEqual({ file: "claude", args: ["--from-override"] });
    expect(args).toEqual(["--session-id", expect.stringMatching(uuid), "--settings", settingsFile]);
    expect(args?.[1]).not.toBe(launchId);
    expect(options?.cwd).toBe(folders.get(otherWorkspace));
    expect(options?.env).toEqual({ PATH: "/usr/bin" });
    const settings = await readFile(settingsFile, "utf8");
    expect(settings).toContain(`http://127.0.0.1:4321/hook/${launchId}/Stop`);
    expect(settings).toContain(`Bearer ${secret}`);
  });

  it("a session in a profile project starts with the overlay", async () => {
    const profileOf = vi.fn(() =>
      Promise.resolve<StoredProfile>({ ...work, parts: { ...work.parts, codex: null } }),
    );
    const { handlers } = create({ listener: fakeListener(), profileOf });
    const { mine } = owners();
    await handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    await handlers["terminal.start"]({ id: terminalId(2), ...codex, workspace: other }, mine);
    await handlers["terminal.start"]({ id: terminalId(3), ...shell }, mine);
    expect(profileOf.mock.calls).toEqual([[projectId], [projectId], [projectId]]);
    for (const [options] of spawnPty.mock.calls) {
      expect(options.env).toEqual({
        PATH: "/usr/bin",
        CLAUDE_CONFIG_DIR: "/profiles/work/claude",
        ANTHROPIC_CONFIG_DIR: workConsole,
      });
    }
    expect(spawnPty).toHaveBeenCalledTimes(3);
  });

  it("a workspace's variables land over the profile's and never reach a sign-in", async () => {
    const environment = {
      set: { SATELLITE_PORT: "20010", CLAUDE_CONFIG_DIR: "/workspace" },
      remove: ["PATH"],
    };
    const profileOf = () => Promise.resolve(work);
    const { handlers } = create({ listener: fakeListener(), profileOf, environment });
    const { mine } = owners();
    await handlers["terminal.start"]({ id: terminalId(1), ...shell }, mine);
    await handlers["terminal.start"]({ id: terminalId(2), ...signIn, tool: "claude" }, mine);
    expect(spawnPty.mock.calls.map(([options]) => options.env)).toEqual([
      {
        SATELLITE_PORT: "20010",
        CLAUDE_CONFIG_DIR: "/workspace",
        ANTHROPIC_CONFIG_DIR: workConsole,
        CODEX_HOME: "/profiles/work/codex",
      },
      {
        PATH: "/usr/bin",
        CLAUDE_CONFIG_DIR: "/profiles/work/claude",
        ANTHROPIC_CONFIG_DIR: workConsole,
        CODEX_HOME: "/profiles/work/codex",
      },
    ]);
  });

  it("a session in a project whose profile can't be read is refused and starts nothing", async () => {
    const sentence =
      "Satellite can't read your profiles, so it won't start this with a guess. Open Settings, Profiles.";
    const listener = fakeListener();
    const sessions = create({
      listener,
      profileOf: () => Promise.reject(new BridgeFailure("refused", sentence)),
    });
    const { mine } = owners();
    for (const [index, request] of [size, codex, shell].entries()) {
      await expect(
        sessions.handlers["terminal.start"]({ id: terminalId(index + 1), ...request }, mine),
      ).rejects.toMatchObject({ code: "refused", message: sentence });
    }
    expect(spawnPty).not.toHaveBeenCalled();
    expect(listener.open).not.toHaveBeenCalled();
    expect(sessions.quitStates().sessions).toBe(0);
  });

  it("a sign-in starts the tool's login in the profile folder with its overlay", async () => {
    const listener = fakeListener();
    const last = fakeLast(recorded);
    const { handlers } = create({ listener, last });
    const { mine } = owners();
    const logins = { claude: ["auth", "login"], codex: ["login"] };
    for (const [index, tool] of (["claude", "codex"] as const).entries()) {
      vi.mocked(resolveTool).mockClear();
      await handlers["terminal.start"]({ id: terminalId(index + 1), ...signIn, tool }, mine);
      expect(resolveTool).toHaveBeenCalledWith(tool, { lookAgain: true });
      expect(spawnPty.mock.calls[index]?.[0]).toEqual({
        command: { file: "claude", args: ["--from-override"] },
        args: logins[tool],
        cwd: work.parts[tool],
        env: {
          PATH: "/usr/bin",
          CLAUDE_CONFIG_DIR: "/profiles/work/claude",
          ANTHROPIC_CONFIG_DIR: workConsole,
          CODEX_HOME: "/profiles/work/codex",
        },
        cols: 80,
        rows: 12,
      });
    }
    expect(listener.open).not.toHaveBeenCalled();
    expect(last.get).not.toHaveBeenCalled();
  });

  it("a cloud copy's GitHub sign-in runs Vercel's command, outside every workspace", async () => {
    const terminals = create();
    const { mine } = owners();
    const asks = { program: "cloud-github", copy: recorded, cols: 80, rows: 12 } as const;
    await terminals.handlers["terminal.start"]({ id: terminalId(1), ...asks }, mine);
    const { args, cwd, env } = spawnPty.mock.calls[0]?.[0] ?? {};
    expect(args).toEqual(["sandbox", "exec", recorded]);
    expect(cwd).toBe(home);
    expect(env).toMatchObject({ VERCEL_TOKEN_STORAGE: "keyring" });
    expect(terminals.quitStates()).toMatchObject({ sessions: 0 });
    expect(terminals.roots()).toEqual([]);
    await expect(
      terminals.handlers["terminal.start"]({ id: terminalId(2), ...asks }, mine),
    ).rejects.toMatchObject({ code: "refused" });
  });

  it("the base sandbox's terminal opens once and tells when it closed", async () => {
    const close = vi.fn();
    const openBase = vi.fn<CloudSessions["openBase"]>(() =>
      Promise.resolve({ args: ["sandbox", "exec"], close }),
    );
    const cloud = {
      ...{ isCopy: () => false, status: () => undefined, heard: () => Promise.resolve() },
      ...{ open: () => Promise.reject(new Error("not asked")), openBase },
    };
    const sessions = create({ cloud });
    const { handlers } = sessions;
    const { mine, sent } = owners();
    const asks = { program: "cloud-base", cols: 80, rows: 12 } as const;
    await handlers["terminal.start"]({ id: terminalId(1), ...asks }, mine);
    await expect(
      handlers["terminal.start"]({ id: terminalId(2), ...asks }, mine),
    ).rejects.toMatchObject({ code: "refused" });
    expect(openBase).toHaveBeenCalledTimes(1);
    expect(sessions.roots()).toEqual([]);
    expect(close).not.toHaveBeenCalled();
    ptys[0]?.exit(1);
    await vi.waitFor(() => {
      expect(close).toHaveBeenCalled();
    }, waitLong);
    expect(sent).toHaveBeenCalledWith(expect.anything(), "terminal.exit", {
      id: terminalId(1),
      exitCode: 1,
      ending: "unexpected",
    });
    await handlers["terminal.start"]({ id: terminalId(3), ...asks }, mine);
    const isClosed = openBase.mock.lastCall?.[0];
    expect(isClosed?.()).toBe(false);
    await handlers["terminal.close"]({ id: terminalId(3) }, mine);
    expect(isClosed?.()).toBe(true);
  });

  it("an agent of a cloud copy opens there and hears the keys that answer it", async () => {
    const cloud = {
      isCopy: (id: string) => id === recorded,
      status: () => "needs-you" as const,
      open: vi.fn<CloudSessions["open"]>(() => Promise.resolve(["sandbox", "exec"])),
      heard: vi.fn<CloudSessions["heard"]>(() => Promise.resolve()),
      openBase: () => Promise.reject(new Error("not asked")),
    };
    const last = fakeLast();
    const terminals = create({ cloud, last });
    const { mine } = owners();
    const workspace = { projectId: recorded, workspace: "main" };
    const asks = { program: "claude", workspace, resume: false, cols: 80, rows: 12 } as const;
    const { "terminal.start": start, "terminal.write": write } = terminals.handlers;
    await start({ id: terminalId(1), ...asks, firstMessage: "Fix the login" }, mine);
    expect(cloud.open).toHaveBeenCalledWith(recorded, {
      ...{ id: terminalId(1), program: "claude", agent: "claude", workspace: "main" },
      ...{ command: null, firstMessage: "Fix the login" },
    });
    expect(last.get).not.toHaveBeenCalled();
    expect(terminals.roots()).toEqual([]);
    expect(terminals.quitStates()).toMatchObject({ sessions: 0 });
    await write({ id: terminalId(1), data: "\r" }, mine);
    expect(cloud.heard).toHaveBeenCalledWith(recorded, terminalId(1), "AnswerKey");
  });

  it("a sign-in for a same part is refused", async () => {
    const profile = { ...work, parts: { ...work.parts, codex: null } };
    const sessions = create({ profile });
    const { mine } = owners();
    await expect(
      sessions.handlers["terminal.start"]({ id: terminalId(1), ...signIn, tool: "codex" }, mine),
    ).rejects.toMatchObject({
      code: "refused",
      message: "This profile uses your setup for that tool. Sign in to it as you normally do.",
    });
    expect(spawnPty).not.toHaveBeenCalled();
    expect(sessions.quitStates().sessions).toBe(0);
  });

  it("a sign-in never reaches the needing list", async () => {
    const onNeeding = vi.fn<(needing: readonly Needing[]) => void>();
    const last = fakeLast();
    const sessions = create({ listener: fakeListener(), last, onNeeding });
    const { mine, sent } = owners();
    await sessions.handlers["terminal.start"]({ id: terminalId(1), ...signIn }, mine);
    ptys[0]?.print("Opening your browser");
    expect(sessions.roots()).toEqual([]);
    expect(sessions.sessionsInside.countInside("/profiles/work")).toBe(0);
    expect(await sessions.stopProject(projectId)).toBe(true);
    expect(ptys[0]?.kill).not.toHaveBeenCalled();
    ptys[0]?.exit(0);
    await vi.waitFor(() => {
      expect(sent).toHaveBeenCalledWith(expect.anything(), "terminal.exit", {
        id: terminalId(1),
        exitCode: 0,
        ending: "ended",
      });
    });
    for (const [needing] of onNeeding.mock.calls) expect(needing).toEqual([]);
    expect(sent.mock.calls.map(([, event]) => event)).not.toContain("sessions.status");
    expect(last.set).not.toHaveBeenCalled();
    expect(last.forget).not.toHaveBeenCalled();
  });

  it("a sign-in for a profile and tool already signing in is refused", async () => {
    const { handlers } = create();
    const { mine, theirs } = owners();
    await handlers["terminal.start"]({ id: terminalId(1), ...signIn }, mine);
    await expect(
      handlers["terminal.start"]({ id: terminalId(2), ...signIn }, theirs),
    ).rejects.toMatchObject({ code: "refused", message: "A sign-in for that is already open." });
    await handlers["terminal.start"]({ id: terminalId(3), ...signIn, tool: "codex" }, mine);
    await handlers["terminal.close"]({ id: terminalId(1) }, mine);
    await handlers["terminal.start"]({ id: terminalId(4), ...signIn }, theirs);
    expect(spawnPty).toHaveBeenCalledTimes(3);
  });

  it("closing the page's owner ends a sign-in, which quitting never counts", async () => {
    const sessions = create();
    const { handlers } = sessions;
    const { pages, first, mine } = owners();
    await handlers["terminal.start"]({ id: terminalId(1), ...signIn }, mine);
    expect(sessions.quitStates()).toEqual({ sessions: 0, midTask: 0, unseen: 0, lost: 0 });
    pages.end(first);
    expect(ptys[0]?.kill).toHaveBeenCalledTimes(1);
  });

  it("a session on your setup starts with today's environment", async () => {
    const { handlers } = create({ listener: fakeListener() });
    const { mine } = owners();
    await handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    await handlers["terminal.start"]({ id: terminalId(2), ...shell }, mine);
    expect(spawnPty.mock.calls.map(([options]) => options.env)).toEqual([
      { PATH: "/usr/bin" },
      { PATH: "/usr/bin" },
    ]);
  });

  it("starts a terminal as the user's shell, with no hooks, conversation or Claude Code check", async () => {
    const listener = fakeListener();
    const last = fakeLast(recorded);
    const sessions = create({ listener, last });
    const { mine } = owners();
    vi.mocked(launchableClaude).mockClear();
    await sessions.handlers["terminal.start"]({ id: terminalId(1), ...shell }, mine);
    expect(spawnPty.mock.calls[0]?.[0]).toMatchObject({
      command: { file: "/bin/zsh", args: [] },
      args: ["-l"],
      cwd: folders.get("main"),
      env: { PATH: "/usr/bin" },
    });
    expect(listener.open).not.toHaveBeenCalled();
    expect(last.get).not.toHaveBeenCalled();
    expect(launchableClaude).not.toHaveBeenCalled();
    expect(sessions.closeState(terminalId(1), mine)).toEqual({ midTask: false, unseen: false });
    expect(sessions.roots()).toMatchObject([{ root: { pid: 4101, shell: true } }]);
  });

  it("reads a shell's exit code as its end, and a signal or a failed start as unexpected", async () => {
    const { handlers } = create();
    const { mine, sent } = owners();
    const ending = async (index: number, act: (pty: (typeof ptys)[number]) => void) => {
      await handlers["terminal.start"]({ id: terminalId(index), ...shell }, mine);
      const pty = ptys.at(-1);
      if (pty === undefined) throw new Error("no terminal");
      act(pty);
      await vi.waitFor(() => {
        expect(sent).toHaveBeenCalledWith(
          expect.anything(),
          "terminal.exit",
          expect.objectContaining({ id: terminalId(index) }),
        );
      });
      return sent.mock.calls.findLast(([, event]) => event === "terminal.exit")?.[2];
    };
    expect(
      await ending(1, (pty) => {
        pty.exit(130);
      }),
    ).toMatchObject({ ending: "ended" });
    expect(
      await ending(2, (pty) => {
        pty.exit(0, 9);
      }),
    ).toMatchObject({ ending: "unexpected" });
    const unstarted = await ending(3, (pty) => {
      pty.pid = 0;
      pty.exit(1);
    });
    expect(unstarted).toMatchObject({ ending: "unexpected" });
  });

  it("starts claude without settings when there is no listener", async () => {
    const { handlers } = create();
    const { mine } = owners();
    await handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    expect(spawnPty.mock.calls[0]?.[0].args).toEqual(["--session-id", expect.stringMatching(uuid)]);
  });

  it("hands the page its terminal's screen only under a live verify driver", async () => {
    const { handlers } = create();
    const { mine } = owners();
    vi.stubEnv("SATELLITE_VERIFY_FOLDER_DIALOG", undefined);
    vi.stubEnv("SATELLITE_VERIFY_DRIVER_PID", String(process.pid));
    try {
      const plain = await handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
      expect(plain).toEqual({ windowsPty: null, driven: false });
      vi.stubEnv("SATELLITE_VERIFY_FOLDER_DIALOG", "/answer");
      const driven = await handlers["terminal.start"]({ id: terminalId(2), ...size }, mine);
      expect(driven).toEqual({ windowsPty: null, driven: true });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  describe("with a custom agent", () => {
    const id = `custom:${terminalId(700)}` as const;
    const otherId = `custom:${terminalId(701)}` as const;
    const program = process.execPath;
    const script = join(tmpdir(), "agent.js");
    const custom = { ...size, program: "custom", agent: id } as const;
    const saved: SavedAgent = {
      id,
      name: "Mine",
      start: [program, "chat"],
      message: [program, script, "--ask", "{message}"],
      resume: [program, "resume"],
    };
    const bare = { ...saved, id: otherId, name: "Bare", message: null, resume: null };
    const report = (state: string) => `\u001b]7501;state=${state}:app=mine\u001b\\`;
    const question = "\u001b]7501;?\u001b\\";

    it("goes to a cloud copy by its program's name, and without a command once it is gone", async () => {
      const open = vi.fn<CloudSessions["open"]>(() => Promise.resolve(["sandbox", "exec"]));
      const cloud = {
        ...{ isCopy: () => true, status: () => undefined },
        ...{ open, heard: () => Promise.resolve() },
        openBase: () => Promise.reject(new Error("not asked")),
      };
      const sessions = create({ cloud, agents: [saved] });
      const { mine } = owners();
      const start = sessions.handlers["terminal.start"];
      await start({ id: terminalId(1), ...custom }, mine);
      await start({ id: terminalId(2), ...custom, agent: otherId }, mine);
      const commands = open.mock.calls.map(([, { command }]) => command);
      expect(commands).toEqual([[nameInCopy(program), "chat"], null]);
    });

    it("starts the saved command with its own arguments and nothing of Claude Code's", async () => {
      const listener = fakeListener();
      const last = fakeLast(recorded);
      const sessions = create({ listener, last, agents: [saved] });
      const { mine, sent } = owners();
      await sessions.handlers["terminal.start"]({ id: terminalId(1), ...custom }, mine);
      const request = 'fix $(id); "this" & {message}';
      await sessions.handlers["terminal.start"](
        { id: terminalId(2), ...custom, firstMessage: request },
        mine,
      );
      expect(spawnPty.mock.calls.map(([{ command, args }]) => ({ command, args }))).toEqual([
        { command: { file: program, args: [] }, args: ["chat"] },
        { command: { file: program, args: [] }, args: [script, "--ask", request] },
      ]);
      expect(listener.open).not.toHaveBeenCalled();
      expect(last.get).not.toHaveBeenCalled();
      expect(last.set).not.toHaveBeenCalled();
      ptys[0]?.print("\u001b]0;A title of its own\u0007plain output\r\n");
      expect(sessions.closeState(terminalId(1), mine)).toEqual({ midTask: false, unseen: true });
      expect(sessions.quitStates()).toMatchObject({ midTask: 0, unseen: 2 });
      expect(sent).not.toHaveBeenCalledWith(
        expect.anything(),
        "sessions.status",
        expect.anything(),
      );
    });

    it("can't see its status until it reports or after a clear, and follows reports between", async () => {
      const onNeeding = vi.fn<(needing: readonly Needing[]) => void>();
      const sessions = create({ onNeeding, agents: [saved] });
      const { mine, sent } = owners();
      await sessions.handlers["terminal.start"]({ id: terminalId(1), ...custom }, mine);
      const facts = () => sessions.closeState(terminalId(1), mine);
      const told = (payload: object) =>
        vi.waitFor(() => {
          const statuses = sent.mock.calls.filter(([, event]) => event === "sessions.status");
          expect(statuses.at(-1)?.[2]).toEqual(payload);
        });
      const base = { id: terminalId(1), failure: null, hooksOff: false };
      ptys[0]?.print(report("idle"));
      expect(facts()).toEqual({ midTask: false, unseen: false });
      await told({ ...base, status: "idle", reported: true });
      ptys[0]?.print(report("working"));
      expect(facts()).toEqual({ midTask: true, unseen: false });
      await told({ ...base, status: "working", reported: true });
      ptys[0]?.print(report("blocked:kind=permission:title=cm0gLXJmIH4=:msg=cnVuIHRoaXM="));
      await told({ ...base, status: "needs-you", reported: true });
      expect(onNeeding).toHaveBeenLastCalledWith([
        { workspace: main, owner: mine, reason: "custom" },
      ]);
      ptys[0]?.print(report("done"));
      await told({ ...base, status: "done", reported: true });
      expect(onNeeding).toHaveBeenLastCalledWith([]);
      ptys[0]?.print(report("clear"));
      await told({ ...base, status: "idle", reported: false });
      expect(facts()).toEqual({ midTask: false, unseen: true });
    });

    it.each([
      ["names another record", report("blocked:id=other")],
      ["holds an unknown state", report("approve")],
      ["holds a control character", report("blocked\nworking")],
      ["is too long", report(`blocked:msg=${"a".repeat(4096)}`)],
      ["never ends", "\u001b]7501;state=blocked"],
      ["sits in another sequence", "\u001b]0;7501;state=blocked\u0007"],
    ])("sets nothing from a report that %s", async (_, data) => {
      const onNeeding = vi.fn<(needing: readonly Needing[]) => void>();
      const sessions = create({ onNeeding, agents: [saved] });
      const { mine, sent } = owners();
      await sessions.handlers["terminal.start"]({ id: terminalId(1), ...custom }, mine);
      onNeeding.mockClear();
      ptys[0]?.print(data);
      await delay(150);
      expect(sessions.closeState(terminalId(1), mine)).toEqual({ midTask: false, unseen: true });
      expect(onNeeding).not.toHaveBeenCalled();
      expect(sent).not.toHaveBeenCalledWith(
        expect.anything(),
        "sessions.status",
        expect.anything(),
      );
      expect(ptys[0]?.write).not.toHaveBeenCalled();
    });

    it.skipIf(process.platform === "win32")(
      "answers the support question once, with the protocol's reply",
      async () => {
        const sessions = create({ agents: [saved] });
        const { mine } = owners();
        await sessions.handlers["terminal.start"]({ id: terminalId(1), ...custom }, mine);
        ptys[0]?.print(question.slice(0, 5));
        ptys[0]?.print(question.slice(5) + question);
        ptys[0]?.print(question);
        expect(ptys[0]?.write).toHaveBeenCalledExactlyOnceWith(question);
        expect(sessions.closeState(terminalId(1), mine)).toEqual({ midTask: false, unseen: true });
      },
    );

    it.runIf(process.platform === "win32")(
      "answers no support question on Windows, where the system's terminal answers first",
      async () => {
        const sessions = create({ agents: [saved] });
        const { mine } = owners();
        await sessions.handlers["terminal.start"]({ id: terminalId(1), ...custom }, mine);
        ptys[0]?.print(question);
        expect(ptys[0]?.write).not.toHaveBeenCalled();
      },
    );

    it.each([
      ["an agent that is gone", { agent: `custom:${terminalId(702)}` as const }, "not-found"],
      ["a resume it doesn't have", { agent: otherId, resume: true }, "refused"],
      ["a message it doesn't take", { agent: otherId, firstMessage: "fix this" }, "refused"],
      ["a request that looks like an option", { firstMessage: "--yolo now" }, "refused"],
      ["a request that starts with a space", { firstMessage: " --yolo now" }, "refused"],
      ["a request that names a file", { firstMessage: "@secrets now" }, "refused"],
    ])("starts nothing for %s", async (_, fields, code) => {
      const { handlers } = create({ agents: [saved, bare] });
      const { mine } = owners();
      await expect(
        handlers["terminal.start"]({ id: terminalId(1), ...custom, ...fields }, mine),
      ).rejects.toMatchObject({ code });
      expect(spawnPty).not.toHaveBeenCalled();
    });

    it("never hands a request to a program that could run it as code, whatever was saved", async () => {
      const message = [program, "-e", "{message}"];
      const { handlers } = create({ agents: [{ ...saved, message }] });
      const { mine } = owners();
      const request = { ...custom, firstMessage: "process exit" };
      await expect(
        handlers["terminal.start"]({ id: terminalId(1), ...request }, mine),
      ).rejects.toMatchObject({ code: "refused" });
      expect(spawnPty).not.toHaveBeenCalled();
    });

    it("says where a program that has gone was, and starts nothing else", async () => {
      const gone = join(home, "gone.exe");
      const { handlers } = create({ agents: [{ ...saved, start: [gone] }] });
      const { mine } = owners();
      const started = handlers["terminal.start"]({ id: terminalId(1), ...custom }, mine);
      await expect(started).rejects.toMatchObject({ code: "tool-missing" });
      await expect(started).rejects.toThrow(gone);
      expect(spawnPty).not.toHaveBeenCalled();
    });

    it("resumes only once no session of that agent is open there, whatever other agents do", async () => {
      const twin = { ...saved, id: otherId, name: "Twin" };
      const { handlers } = create({ agents: [saved, twin] });
      const { mine } = owners();
      await handlers["terminal.start"]({ id: terminalId(1), ...custom }, mine);
      await expect(
        handlers["terminal.start"]({ id: terminalId(2), ...custom, resume: true }, mine),
      ).rejects.toMatchObject({ code: "refused" });
      await handlers["terminal.start"](
        { id: terminalId(3), ...custom, agent: otherId, resume: true },
        mine,
      );
      expect(spawnPty.mock.calls.at(-1)?.[0].args).toEqual(["resume"]);
      expect(spawnPty).toHaveBeenCalledTimes(2);
    });

    it("holds a lost session, and resumes nothing there until it is gone", async () => {
      const last = fakeLast();
      const { handlers } = create({ last, agents: [saved] });
      const { mine } = owners();
      await handlers["terminal.start"]({ id: terminalId(1), ...custom }, mine);
      ptys[0]?.lose();
      expect(last.hold.mock.calls[0]?.[0].sessionId).toMatch(uuid);
      await expect(
        handlers["terminal.start"]({ id: terminalId(2), ...custom, resume: true }, mine),
      ).rejects.toMatchObject({ code: "refused" });
      expect(spawnPty).toHaveBeenCalledTimes(1);
    });
  });

  describe("with Grok Build", () => {
    const report = (state: string) => `\u001b]7501;state=${state}:app=grok\u001b\\`;
    const question = "\u001b]7501;?\u001b\\";

    it("starts Grok Build on its own, out of a shared background service, with the request after the options", async () => {
      const listener = fakeListener();
      const last = fakeLast(recorded);
      const { handlers } = create({ listener, last });
      const { mine } = owners();
      vi.mocked(launchableClaude).mockClear();
      await handlers["terminal.start"]({ id: terminalId(1), ...grok }, mine);
      await handlers["terminal.start"](
        { id: terminalId(2), ...grok, workspace: other, firstMessage: "login --yolo" },
        mine,
      );
      expect(spawnPty.mock.calls[0]?.[0]).toMatchObject({ args: ["--no-leader"] });
      expect(spawnPty.mock.calls[1]?.[0]).toMatchObject({
        args: ["--no-leader", "--", "login --yolo"],
        cwd: folders.get(otherWorkspace),
        env: { PATH: "/usr/bin" },
      });
      expect(listener.open).not.toHaveBeenCalled();
      expect(last.get).not.toHaveBeenCalled();
      expect(launchableClaude).not.toHaveBeenCalled();
    });

    it("never runs a Grok Build older than Satellite needs, and resumes nothing", async () => {
      vi.mocked(launchableGrok).mockResolvedValueOnce({
        state: "too-old",
        version: "1.0.106",
        minimum: "2.0.13",
      });
      const { handlers } = create();
      const { mine } = owners();
      await expect(
        handlers["terminal.start"]({ id: terminalId(1), ...grok }, mine),
      ).rejects.toMatchObject({ code: "tool-missing" });
      await expect(
        handlers["terminal.start"]({ id: terminalId(2), ...grok, resume: true }, mine),
      ).rejects.toMatchObject({ code: "invalid-request" });
      expect(spawnPty).not.toHaveBeenCalled();
    });

    it("answers the support question, whole or cut, and follows the reports that come after", async () => {
      const sessions = create();
      const { mine, sent } = owners();
      const platform = process.platform;
      Object.defineProperty(process, "platform", { value: "linux" });
      try {
        await sessions.handlers["terminal.start"]({ id: terminalId(1), ...grok }, mine);
      } finally {
        Object.defineProperty(process, "platform", { value: platform });
      }
      ptys[0]?.print(question.slice(0, 5));
      expect(ptys[0]?.write).not.toHaveBeenCalled();
      ptys[0]?.print(`${question.slice(5)}\u001b[c`);
      ptys[0]?.print(question);
      expect(ptys[0]?.write).toHaveBeenCalledExactlyOnceWith(question);
      expect(sessions.closeState(terminalId(1), mine)).toEqual({ midTask: false, unseen: true });
      ptys[0]?.print(report("blocked") + "\u001b]7501;state=working:id=sub\u001b\\");
      expect(sessions.closeState(terminalId(1), mine)).toEqual({ midTask: true, unseen: false });
      await vi.waitFor(() => {
        expect(sent).toHaveBeenCalledWith(
          expect.anything(),
          "sessions.status",
          expect.objectContaining({ status: "needs-you" }),
        );
      });
    });

    it("answers no support question on Windows, where the system's terminal answers first", async () => {
      const sessions = create();
      const { mine } = owners();
      const platform = process.platform;
      Object.defineProperty(process, "platform", { value: "win32" });
      try {
        await sessions.handlers["terminal.start"]({ id: terminalId(1), ...grok }, mine);
      } finally {
        Object.defineProperty(process, "platform", { value: platform });
      }
      ptys[0]?.print(question);
      expect(ptys[0]?.write).not.toHaveBeenCalled();
      expect(sessions.closeState(terminalId(1), mine)).toEqual({ midTask: false, unseen: true });
    });

    it("answers the support question once, and never for Claude Code, Codex or a terminal", async () => {
      const sessions = create({ listener: fakeListener() });
      const { mine } = owners();
      await sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
      await sessions.handlers["terminal.start"]({ id: terminalId(2), ...shell }, mine);
      await sessions.handlers["terminal.start"]({ id: terminalId(3), ...codex }, mine);
      for (const pty of ptys) pty.print(question);
      for (const pty of ptys) expect(pty.write).not.toHaveBeenCalled();
    });
  });

  describe("with Codex", () => {
    const report = (state: string) => `\u001b]7501;state=${state}:app=codex\u001b\\`;

    it("starts Codex on its own, with no hooks, recorded conversation or Claude Code check", async () => {
      const listener = fakeListener();
      const last = fakeLast(recorded);
      const { handlers } = create({ listener, last });
      const { mine } = owners();
      vi.mocked(launchableClaude).mockClear();
      await handlers["terminal.start"](
        { id: terminalId(1), ...codex, workspace: other, firstMessage: "resume --last" },
        mine,
      );
      expect(spawnPty.mock.calls[0]?.[0]).toMatchObject({
        args: ["--no-daemon", "-c", 'tui.terminal_title=["thread-name"]', "--", "resume --last"],
        cwd: folders.get(otherWorkspace),
        env: { PATH: "/usr/bin" },
      });
      expect(listener.open).not.toHaveBeenCalled();
      expect(last.get).not.toHaveBeenCalled();
      expect(last.set).not.toHaveBeenCalled();
      expect(launchableClaude).not.toHaveBeenCalled();
    });

    it("never runs a Codex older than Satellite needs", async () => {
      vi.mocked(launchableCodex).mockResolvedValueOnce({
        state: "too-old",
        version: "0.171.0",
        minimum: "0.172.0",
      });
      const { handlers } = create();
      const { mine } = owners();
      await expect(
        handlers["terminal.start"]({ id: terminalId(1), ...codex }, mine),
      ).rejects.toMatchObject({ code: "tool-missing" });
      expect(spawnPty).not.toHaveBeenCalled();
    });

    it("can't see its status before a report or after a clear, and follows reports between", async () => {
      const sessions = create();
      const { mine, sent } = owners();
      await sessions.handlers["terminal.start"]({ id: terminalId(1), ...codex }, mine);
      const facts = () => sessions.closeState(terminalId(1), mine);
      expect(facts()).toEqual({ midTask: false, unseen: true });
      const whole = report("working");
      ptys[0]?.print(whole.slice(0, 12));
      ptys[0]?.print(whole.slice(12));
      expect(facts()).toEqual({ midTask: true, unseen: false });
      expect(sent).toHaveBeenCalledWith(
        expect.anything(),
        "sessions.status",
        expect.objectContaining({ status: "working", hooksOff: false }),
      );
      ptys[0]?.print(report("blocked"));
      await vi.waitFor(() => {
        expect(sent).toHaveBeenCalledWith(
          expect.anything(),
          "sessions.status",
          expect.objectContaining({ status: "needs-you" }),
        );
      });
      ptys[0]?.print(report("clear"));
      await vi.waitFor(() => {
        expect(facts()).toEqual({ midTask: false, unseen: true });
      });
    });

    it("applies a flood of reports ten times a second and ends on the newest", async () => {
      const onNeeding = vi.fn();
      const { handlers } = create({ onNeeding });
      const { mine, sent } = owners();
      await handlers["terminal.start"]({ id: terminalId(1), ...codex }, mine);
      onNeeding.mockClear();
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        for (let index = 0; index < 500; index += 1) {
          ptys[0]?.print(report(index % 2 === 0 ? "blocked" : "working"));
        }
        ptys[0]?.print(report("done"));
        expect(onNeeding).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(300);
        expect(onNeeding).toHaveBeenCalledTimes(2);
        expect(sent.mock.calls.at(-1)?.[2]).toMatchObject({ status: "done" });
      } finally {
        vi.useRealTimers();
      }
    });

    it("counts a report still waiting when closing or quitting asks", async () => {
      const sessions = create();
      const { mine } = owners();
      await sessions.handlers["terminal.start"]({ id: terminalId(1), ...codex }, mine);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        ptys[0]?.print(report("done"));
        ptys[0]?.print(report("working"));
        expect(sessions.closeState(terminalId(1), mine)).toEqual({ midTask: true, unseen: false });
        expect(sessions.quitStates()).toMatchObject({ midTask: 1, unseen: 0 });
        ptys[0]?.print(report("clear"));
        expect(sessions.closeState(terminalId(1), mine)).toEqual({ midTask: false, unseen: true });
        expect(sessions.quitStates()).toMatchObject({ midTask: 0, unseen: 1 });
      } finally {
        vi.useRealTimers();
      }
    });

    it("sets no status from what another program prints", async () => {
      const sessions = create({ listener: fakeListener() });
      const { mine, sent } = owners();
      await sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
      await sessions.handlers["terminal.start"]({ id: terminalId(2), ...shell }, mine);
      for (const pty of ptys) pty.print(report("blocked"));
      expect(sent).not.toHaveBeenCalledWith(
        expect.anything(),
        "sessions.status",
        expect.anything(),
      );
    });

    it("ignores a report still waiting when Codex ends", async () => {
      const { handlers } = create();
      const { mine, sent } = owners();
      await handlers["terminal.start"]({ id: terminalId(1), ...codex }, mine);
      ptys[0]?.print(report("working"));
      ptys[0]?.print(report("blocked"));
      ptys[0]?.exit(0);
      await delay(250);
      expect(sent).not.toHaveBeenCalledWith(
        expect.anything(),
        "sessions.status",
        expect.objectContaining({ status: "needs-you" }),
      );
    });

    it("opens its own list to resume, only once no Codex session is open in that workspace", async () => {
      const { handlers } = create();
      const { mine } = owners();
      const resume = { ...codex, resume: true };
      await handlers["terminal.start"]({ id: terminalId(1), ...codex }, mine);
      await handlers["terminal.start"]({ id: terminalId(2), ...resume, workspace: other }, mine);
      expect(spawnPty.mock.calls[1]?.[0].args.at(-1)).toBe("resume");
      await expect(
        handlers["terminal.start"]({ id: terminalId(3), ...resume }, mine),
      ).rejects.toMatchObject({ code: "refused" });
      ptys[0]?.exit(0);
      await handlers["terminal.start"]({ id: terminalId(4), ...resume }, mine);
      expect(ptys).toHaveLength(3);
    });

    it("refuses a resume when a new session opens there while it gets ready", async () => {
      const { handlers } = create();
      const { mine } = owners();
      const checked = Promise.withResolvers<Awaited<ReturnType<typeof launchableCodex>>>();
      vi.mocked(launchableCodex).mockClear().mockReturnValueOnce(checked.promise);
      const resume = { ...codex, resume: true };
      const resumed = handlers["terminal.start"]({ id: terminalId(1), ...resume }, mine);
      await vi.waitFor(() => {
        expect(launchableCodex).toHaveBeenCalledTimes(1);
      });
      await handlers["terminal.start"]({ id: terminalId(2), ...codex }, mine);
      checked.resolve({ state: "ready", version: "0.172.0" });
      await expect(resumed).rejects.toMatchObject({ code: "refused" });
      expect(spawnPty).toHaveBeenCalledTimes(1);
    });

    it("holds a lost Codex session, and resumes nothing there until it is gone", async () => {
      const last = fakeLast();
      const { handlers } = create({ last });
      const { mine } = owners();
      await handlers["terminal.start"]({ id: terminalId(1), ...codex }, mine);
      ptys[0]?.lose();
      expect(last.hold).toHaveBeenCalledWith(
        expect.objectContaining({ pid: 4101, folder: folders.get("main") }),
      );
      const resume = { ...codex, resume: true };
      await expect(
        handlers["terminal.start"]({ id: terminalId(2), ...resume }, mine),
      ).rejects.toMatchObject({ code: "refused" });
      vi.mocked(isGone).mockReturnValue(true);
      await handlers["terminal.start"]({ id: terminalId(3), ...resume }, mine);
      expect(ptys).toHaveLength(2);
    });

    it("resumes nothing in a folder with a hold saved before Satellite restarted", async () => {
      const last = fakeLast();
      const hold = {
        launch: terminalId(900),
        sessionId: recorded,
        folder: folders.get("main") ?? "",
        pid: 4999,
        host: 4000,
        before: 1,
        after: 1,
        lost: 1,
        timer: 1,
      };
      last.held.mockResolvedValue([hold]);
      const { handlers } = create({ last });
      const { mine } = owners();
      const resume = { ...codex, resume: true };
      await expect(
        handlers["terminal.start"]({ id: terminalId(1), ...resume }, mine),
      ).rejects.toMatchObject({ code: "refused" });
      await handlers["terminal.start"]({ id: terminalId(2), ...resume, workspace: other }, mine);
      expect(ptys).toHaveLength(1);
    });
  });

  it("refuses to resume a session that is open", async () => {
    const { handlers } = create({ listener: fakeListener(), last: fakeLast(recorded) });
    const { mine } = owners();
    await handlers["terminal.start"]({ id: terminalId(1), ...size, resume: true }, mine);
    expect(spawnPty.mock.calls[0]?.[0].args.slice(0, 2)).toEqual(["--resume", recorded]);
    await expect(
      handlers["terminal.start"]({ id: terminalId(2), ...size, resume: true }, mine),
    ).rejects.toMatchObject({
      code: "refused",
      message: "That session is already open in another tab.",
    });
    expect(await handlers["sessions.resumable"]({ workspace: main }, mine)).toEqual({
      resumable: false,
      unconfirmed: null,
    });
    ptys[0]?.exit(0);
    expect(await handlers["sessions.resumable"]({ workspace: main }, mine)).toEqual({
      resumable: true,
      unconfirmed: null,
    });
    expect(ptys).toHaveLength(1);
  });

  it("refuses to resume a session still being ended", async () => {
    const { handlers } = create({ listener: fakeListener(), last: fakeLast(recorded) });
    const { mine } = owners();
    await handlers["terminal.start"]({ id: terminalId(1), ...size, resume: true }, mine);
    ptys[0]?.kill.mockImplementation(() => new Promise<void>(() => undefined));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], fakeNodeBuiltins: true });
    try {
      await handlers["terminal.close"]({ id: terminalId(1) }, mine);
      const refused = expect(
        handlers["terminal.start"]({ id: terminalId(2), ...size, resume: true }, mine),
      ).rejects.toMatchObject({ code: "refused" });
      await vi.advanceTimersByTimeAsync(quitBoundMs);
      await refused;
    } finally {
      vi.useRealTimers();
    }
    expect(ptys).toHaveLength(1);
  });

  it("offers the resume once a closed session's process is gone", async () => {
    const { handlers } = create({ listener: fakeListener(), last: fakeLast(recorded) });
    const { mine } = owners();
    await handlers["terminal.start"]({ id: terminalId(1), ...size, resume: true }, mine);
    let killed: () => void = () => undefined;
    ptys[0]?.kill.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          killed = resolve;
        }),
    );
    await handlers["terminal.close"]({ id: terminalId(1) }, mine);
    const answer = handlers["sessions.resumable"]({ workspace: main }, mine);
    await delay(50);
    ptys[0]?.exit(0, 1);
    killed();
    expect(await answer).toEqual({ resumable: true, unconfirmed: null });
  });

  it("refuses to resume where nothing is recorded", async () => {
    const { handlers } = create({ last: fakeLast() });
    const { mine } = owners();
    await expect(
      handlers["terminal.start"]({ id: terminalId(1), ...size, resume: true }, mine),
    ).rejects.toMatchObject({ code: "not-found" });
    expect(await handlers["sessions.resumable"]({ workspace: main }, mine)).toEqual({
      resumable: false,
      unconfirmed: null,
    });
    folders.delete("main");
    await expect(handlers["terminal.start"]({ id: terminalId(1), ...size }, mine)).rejects.toThrow(
      "no such folder",
    );
    expect(ptys).toHaveLength(0);
  });

  it("removes the settings file when claude exits", async () => {
    const listener = fakeListener();
    const { handlers } = create({ listener });
    const { mine, sent } = owners();
    const id = terminalId(1);
    await handlers["terminal.start"]({ id, ...size }, mine);
    const launchId = listener.open.mock.calls[0]?.[0] ?? "";
    const settingsFile = join(home, "sessions", `${launchId}.json`);
    expect(await exists(settingsFile)).toBe(true);
    ptys[0]?.exit(0);
    await vi.waitFor(() => {
      expect(sent).toHaveBeenCalledWith(expect.anything(), "terminal.exit", {
        id,
        exitCode: 0,
        ending: "ended",
      });
    });
    expect(listener.close).toHaveBeenCalledWith(launchId);
    expect(await exists(settingsFile)).toBe(false);
  });

  it("tells a failed resume from a crash and from an end Satellite caused", async () => {
    const last = fakeLast(recorded);
    const listener = fakeListener();
    const sessions = create({ listener, last });
    const { mine, sent } = owners();
    const endings = () =>
      sent.mock.calls.flatMap(([, event, payload]) => (event === "terminal.exit" ? [payload] : []));
    await sessions.handlers["terminal.start"]({ id: terminalId(1), ...size, resume: true }, mine);
    ptys[0]?.exit(1);
    await vi.waitFor(() => {
      expect(endings()).toHaveLength(1);
    });
    expect(last.forget).toHaveBeenCalledWith(main, recorded);
    await sessions.handlers["terminal.start"]({ id: terminalId(2), ...size }, mine);
    ptys[1]?.exit(0, 9);
    await sessions.handlers["terminal.start"]({ id: terminalId(3), ...size, resume: true }, mine);
    const stopping = sessions.sessionsInside.stopInside(folders.get("main") ?? "");
    ptys[2]?.exit(0, 1);
    await stopping;
    await vi.waitFor(() => {
      expect(endings()).toHaveLength(3);
    });
    expect(endings()).toEqual([
      { id: terminalId(1), exitCode: 1, ending: "resume-failed" },
      { id: terminalId(2), exitCode: 0, ending: "unexpected" },
      { id: terminalId(3), exitCode: 0, ending: "ended" },
    ]);
    expect(last.forget).toHaveBeenCalledTimes(1);
  });

  it("keeps the record of a resumed session that was killed, or that crashed after it had resumed", async () => {
    for (const [ran, exitCode, signal] of [
      [0, 0, 9],
      [failedResumeMs + 1, 1, undefined],
    ] as const) {
      const last = fakeLast(recorded);
      const { handlers } = create({ listener: fakeListener(), last });
      const { mine, sent } = owners();
      await handlers["terminal.start"]({ id: terminalId(1), ...size, resume: true }, mine);
      const clock = vi.spyOn(performance, "now").mockReturnValue(performance.now() + ran);
      ptys.at(-1)?.exit(exitCode, signal);
      await vi.waitFor(() => {
        expect(sent).toHaveBeenCalledWith(expect.anything(), "terminal.exit", {
          id: terminalId(1),
          exitCode,
          ending: "unexpected",
        });
      });
      clock.mockRestore();
      expect(last.forget).not.toHaveBeenCalled();
    }
  });

  it("keeps the record of a resumed session that fails while no listener runs", async () => {
    const last = fakeLast(recorded);
    const { handlers } = create({ last });
    const { mine, sent } = owners();
    await handlers["terminal.start"]({ id: terminalId(1), ...size, resume: true }, mine);
    ptys[0]?.exit(1);
    await vi.waitFor(() => {
      expect(sent).toHaveBeenCalledWith(expect.anything(), "terminal.exit", {
        id: terminalId(1),
        exitCode: 1,
        ending: "unexpected",
      });
    });
    expect(last.forget).not.toHaveBeenCalled();
  });

  it("keeps the record of a resumed session that never started", async () => {
    const last = fakeLast(recorded);
    const { handlers } = create({ listener: fakeListener(), last });
    const { mine, sent } = owners();
    const logged = vi.spyOn(console, "error").mockReturnValue(undefined);
    try {
      await handlers["terminal.start"]({ id: terminalId(1), ...size, resume: true }, mine);
      if (ptys[0] !== undefined) ptys[0].pid = 0;
      ptys[0]?.exit(-1);
      await vi.waitFor(() => {
        expect(sent).toHaveBeenCalledWith(expect.anything(), "terminal.exit", {
          id: terminalId(1),
          exitCode: -1,
          ending: "unexpected",
        });
      });
      expect(last.forget).not.toHaveBeenCalled();
      expect(logged).toHaveBeenCalledWith("Claude Code could not start", -1);
    } finally {
      logged.mockRestore();
    }
  });

  it("tells its page when a hook changes the status", async () => {
    const listener = fakeListener();
    const last = fakeLast();
    const sessions = create({ listener, last });
    const { mine, sent } = owners();
    const id = terminalId(1);
    await sessions.handlers["terminal.start"]({ id, ...size }, mine);
    const launchId = listener.open.mock.calls[0]?.[0] ?? "";
    const statuses = () =>
      sent.mock.calls.flatMap(([, event, payload]) =>
        event === "sessions.status" ? [payload] : [],
      );
    const started = spawnPty.mock.calls[0]?.[0].args[1];
    sessions.hookEvent("4f5a6b7c-8d9e-4f0a-9b1c-2d3e4f5a6b7c", { name: "Stop" }, null);
    expect(statuses()).toEqual([]);
    sessions.hookEvent(launchId, { name: "UserPromptSubmit" }, null);
    await vi.waitFor(() => {
      expect(last.set).toHaveBeenCalledWith(main, started);
    });
    await vi.waitFor(() => {
      expect(statuses()).toEqual([
        { id, status: "working", failure: null, hooksOff: false, reported: false },
      ]);
    });
    sessions.hookEvent(launchId, { name: "PermissionRequest", agent: "" }, null);
    await vi.waitFor(() => {
      expect(statuses().at(-1)).toEqual({
        id,
        status: "needs-you",
        failure: null,
        hooksOff: false,
        reported: false,
      });
    });
    expect(statuses()).toHaveLength(2);
    sessions.hookEvent(launchId, { name: "StopFailure", failure: "limit" }, null);
    await vi.waitFor(() => {
      expect(statuses().at(-1)).toEqual({
        id,
        status: "idle",
        failure: "limit",
        hooksOff: false,
        reported: false,
      });
    });
    ptys[0]?.exit(0);
    expect(statuses().at(-1)).toEqual({
      id,
      status: "stopped",
      failure: null,
      hooksOff: false,
      reported: false,
    });
    sessions.hookEvent(launchId, { name: "UserPromptSubmit" }, null);
    expect(statuses().at(-1)).toEqual({
      id,
      status: "stopped",
      failure: null,
      hooksOff: false,
      reported: false,
    });
    expect(last.set).toHaveBeenCalledTimes(1);
  });

  it("tells who needs you as hooks arrive", async () => {
    const listener = fakeListener();
    const onNeeding = vi.fn<(needing: readonly Needing[]) => void>();
    const sessions = create({ listener, onNeeding });
    const { mine } = owners();
    await sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    await sessions.handlers["terminal.start"](
      { id: terminalId(2), ...size, workspace: other },
      mine,
    );
    const [first, second] = listener.open.mock.calls.map(([launchId]) => launchId);
    sessions.hookEvent(first ?? "", { name: "PermissionRequest", agent: "" }, null);
    expect(onNeeding).toHaveBeenLastCalledWith([
      { workspace: main, owner: mine, reason: "claude" },
    ]);
    sessions.hookEvent(first ?? "", { name: "PostToolUse", agent: "" }, null);
    expect(onNeeding).toHaveBeenLastCalledWith([]);
    sessions.hookEvent(second ?? "", { name: "PermissionRequest", agent: "" }, null);
    expect(onNeeding).toHaveBeenLastCalledWith([
      { workspace: other, owner: mine, reason: "claude" },
    ]);
    await sessions.handlers["terminal.close"]({ id: terminalId(2) }, mine);
    expect(onNeeding).toHaveBeenLastCalledWith([]);
    sessions.hookEvent(first ?? "", { name: "PermissionRequest", agent: "" }, null);
    ptys[0]?.exit(0);
    expect(onNeeding).toHaveBeenLastCalledWith([]);
  });

  it("tells the page where the agents of a session work, in order", async () => {
    const listener = fakeListener();
    const worktree = join(folders.get("main") ?? "", ".claude", "worktrees", "auth");
    const sessions = create({
      listener,
      foldersOf: () =>
        Promise.resolve([
          { key: "main", path: folders.get("main") ?? "" },
          { key: otherWorkspace, path: worktree },
        ]),
    });
    const { mine, sent } = owners();
    await sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    const launchId = listener.open.mock.calls[0]?.[0] ?? "";
    const tool = (agent: string, path: string, named = true) => {
      sessions.hookEvent(launchId, { name: "PostToolUse", agent, place: { path, named } }, null);
    };
    const work = () =>
      sent.mock.calls.flatMap(([, event, payload]) =>
        event === "sessions.work"
          ? [
              bridgeEvents["sessions.work"]
                .parse(payload)
                .places.map(({ workspace, active, file }) => ({ workspace, active, file })),
            ]
          : [],
      );
    tool("", join(folders.get("main") ?? "", "app.ts"));
    tool("agent-1", join(worktree, "src", "login.ts"));
    sessions.hookEvent(launchId, { name: "SubagentStop", agent: "agent-1" }, null);
    await vi.waitFor(() => {
      expect(work().at(-1)).toEqual([
        { workspace: otherWorkspace, active: false, file: join("src", "login.ts") },
      ]);
    }, waitLong);
    expect(work()[0]).toEqual([
      { workspace: otherWorkspace, active: true, file: join("src", "login.ts") },
    ]);
    tool("", worktree, false);
    sessions.hookEvent(launchId, { name: "Stop" }, null);
    await vi.waitFor(() => {
      expect(work().at(-1)).toEqual([{ workspace: otherWorkspace, active: false, file: null }]);
    }, waitLong);
  });

  it("rests a subagent when Stop follows an interrupt, and keeps it on a plain Stop", async () => {
    const listener = fakeListener();
    const worktree = join(folders.get("main") ?? "", ".claude", "worktrees", "auth");
    const sessions = create({
      listener,
      foldersOf: () =>
        Promise.resolve([
          { key: "main", path: folders.get("main") ?? "" },
          { key: otherWorkspace, path: worktree },
        ]),
    });
    const { mine, sent } = owners();
    const id = terminalId(1);
    await sessions.handlers["terminal.start"]({ id, ...size }, mine);
    const launchId = listener.open.mock.calls[0]?.[0] ?? "";
    const hook = (event: SessionEvent) => {
      sessions.hookEvent(launchId, event, null);
    };
    const active = () =>
      sent.mock.calls
        .flatMap(([, event, payload]) =>
          event === "sessions.work" ? [bridgeEvents["sessions.work"].parse(payload).places] : [],
        )
        .at(-1)
        ?.map((place) => place.active);
    hook({ name: "UserPromptSubmit" });
    hook({
      name: "PostToolUse",
      agent: "agent-1",
      place: { path: join(worktree, "a.ts"), named: true },
    });
    await vi.waitFor(() => {
      expect(active()).toEqual([true]);
    }, waitLong);
    hook({ name: "Stop" });
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(active()).toEqual([true]);
    hook({ name: "UserPromptSubmit" });
    await sessions.handlers["terminal.write"]({ id, data: "\u0003" }, mine);
    hook({ name: "Stop" });
    await vi.waitFor(() => {
      expect(active()).toEqual([false]);
    }, waitLong);
  });

  it("records the session id the latest hook carried, so a cleared session resumes as shown", async () => {
    const listener = fakeListener();
    const last = fakeLast();
    const sessions = create({ listener, last });
    const { mine } = owners();
    await sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    const launchId = listener.open.mock.calls[0]?.[0] ?? "";
    const cleared = "3e4f5a6b-7c8d-4e9f-8a1b-2c3d4e5f6a7b";
    sessions.hookEvent(launchId, { name: "Stop" }, cleared);
    sessions.hookEvent("4f5a6b7c-8d9e-4f0a-9b1c-2d3e4f5a6b7c", { name: "Stop" }, randomUUID());
    sessions.hookEvent(launchId, { name: "UserPromptSubmit" }, null);
    await vi.waitFor(() => {
      expect(last.set).toHaveBeenLastCalledWith(main, cleared);
    });
  });

  it("records the newer prompt's session when the lookups answer out of order", async () => {
    const listener = fakeListener();
    const last = fakeLast();
    const lookups: PromiseWithResolvers<StoredProfile | undefined>[] = [];
    const holding = { on: false };
    const sessions = create({
      listener,
      last,
      profileOf: () => {
        if (!holding.on) return Promise.resolve(undefined);
        const lookup = Promise.withResolvers<StoredProfile | undefined>();
        lookups.push(lookup);
        return lookup.promise;
      },
    });
    const { mine } = owners();
    await sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    await sessions.handlers["terminal.start"]({ id: terminalId(2), ...size }, mine);
    holding.on = true;
    const [first, second] = listener.open.mock.calls.map(([launchId]) => launchId);
    const older = randomUUID();
    const newer = randomUUID();
    sessions.hookEvent(first ?? "", { name: "UserPromptSubmit" }, older);
    sessions.hookEvent(second ?? "", { name: "UserPromptSubmit" }, newer);
    lookups[1]?.resolve(undefined);
    await vi.waitFor(() => {
      expect(last.set).toHaveBeenCalledWith(main, newer);
    });
    lookups[0]?.resolve(undefined);
    await new Promise((settled) => setImmediate(settled));
    expect(last.set).not.toHaveBeenCalledWith(main, older);
  });

  it("an old folder's later prompt never keeps a current one from recording", async () => {
    const listener = fakeListener();
    const last = fakeLast();
    const current: { profile: StoredProfile | undefined } = { profile: undefined };
    const lookups: PromiseWithResolvers<StoredProfile | undefined>[] = [];
    const holding = { on: false };
    const sessions = create({
      listener,
      last,
      profileOf: () => {
        if (!holding.on) return Promise.resolve(current.profile);
        const lookup = Promise.withResolvers<StoredProfile | undefined>();
        lookups.push(lookup);
        return lookup.promise;
      },
    });
    const { mine } = owners();
    await sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    current.profile = work;
    await sessions.handlers["terminal.start"]({ id: terminalId(2), ...size }, mine);
    holding.on = true;
    const [old, fresh] = listener.open.mock.calls.map(([launchId]) => launchId);
    const kept = randomUUID();
    sessions.hookEvent(fresh ?? "", { name: "UserPromptSubmit" }, kept);
    sessions.hookEvent(old ?? "", { name: "UserPromptSubmit" }, randomUUID());
    lookups[1]?.resolve(work);
    lookups[0]?.resolve(work);
    await vi.waitFor(() => {
      expect(last.set).toHaveBeenCalledWith(main, kept);
    });
    expect(last.set).toHaveBeenCalledOnce();
  });

  it("records a prompt's session only while the project still starts with that Claude folder", async () => {
    const listener = fakeListener();
    const last = fakeLast();
    const current: { profile: StoredProfile | undefined } = { profile: undefined };
    const sessions = create({ listener, last, profileOf: () => Promise.resolve(current.profile) });
    const { mine } = owners();
    await sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    const old = listener.open.mock.calls[0]?.[0] ?? "";
    current.profile = work;
    await sessions.handlers["terminal.start"]({ id: terminalId(2), ...size }, mine);
    const fresh = listener.open.mock.calls[1]?.[0] ?? "";
    const before = randomUUID();
    const after = randomUUID();
    sessions.hookEvent(old, { name: "UserPromptSubmit" }, before);
    sessions.hookEvent(fresh, { name: "UserPromptSubmit" }, after);
    await vi.waitFor(() => {
      expect(last.set).toHaveBeenCalledWith(main, after);
    });
    expect(last.set).not.toHaveBeenCalledWith(main, before);
  });

  it("shows a busy session's status at most ten times a second", async () => {
    const listener = fakeListener();
    const sessions = create({ listener });
    const { mine, sent } = owners();
    await sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    const launchId = listener.open.mock.calls[0]?.[0] ?? "";
    const statuses = () =>
      sent.mock.calls.flatMap(([, event, payload]) =>
        event === "sessions.status" ? [payload] : [],
      );
    for (let index = 0; index < 50; index += 1) {
      sessions.hookEvent(launchId, { name: "PermissionRequest", agent: "" }, null);
      sessions.hookEvent(launchId, { name: "PostToolUse", agent: "" }, null);
    }
    sessions.hookEvent(launchId, { name: "Stop" }, null);
    expect(statuses()).toHaveLength(1);
    await vi.waitFor(() => {
      expect(statuses().at(-1)).toEqual({
        id: terminalId(1),
        status: "done",
        failure: null,
        hooksOff: false,
        reported: false,
      });
    });
    expect(statuses()).toHaveLength(2);
  });

  describe("keys and quiet", () => {
    const started = async (firstMessage?: string) => {
      const listener = fakeListener();
      const sessions = create({ listener });
      const { mine, sent } = owners();
      const id = terminalId(1);
      await sessions.handlers["terminal.start"]({ id, ...size, firstMessage }, mine);
      const launchId = listener.open.mock.calls[0]?.[0] ?? "";
      const latest = () =>
        sent.mock.calls
          .flatMap(([, event, payload]) => (event === "sessions.status" ? [payload] : []))
          .at(-1);
      const write = (data: string) => sessions.handlers["terminal.write"]({ id, data }, mine);
      const hook = (event: SessionEvent) => {
        sessions.hookEvent(launchId, event, null);
      };
      return { id, latest, write, hook };
    };

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
      return () => {
        vi.useRealTimers();
      };
    });

    it("answers on a digit, rests on Escape and types every key through", async () => {
      const { id, latest, write, hook } = await started();
      hook({ name: "PermissionRequest", agent: "" });
      await write("1");
      await vi.advanceTimersByTimeAsync(200);
      expect(latest()).toEqual({
        id,
        status: "working",
        failure: null,
        hooksOff: false,
        reported: false,
      });
      hook({ name: "PermissionRequest", agent: "" });
      await write("\u001b");
      await vi.advanceTimersByTimeAsync(200);
      expect(latest()).toEqual({
        id,
        status: "idle",
        failure: null,
        hooksOff: false,
        reported: false,
      });
      expect(ptys[0]?.write.mock.calls).toEqual([["1"], ["\u001b"]]);
    });

    it("stops counting a dismissed need until the session needs you anew", async () => {
      const listener = fakeListener();
      const onNeeding = vi.fn<(needing: readonly Needing[]) => void>();
      const sessions = create({ listener, onNeeding });
      const { mine, theirs } = owners();
      const id = terminalId(1);
      await sessions.handlers["terminal.start"]({ id, ...size }, mine);
      const launchId = listener.open.mock.calls[0]?.[0] ?? "";
      const counted = () => onNeeding.mock.calls.at(-1)?.[0].length;
      sessions.hookEvent(launchId, { name: "PermissionRequest", agent: "" }, null);
      expect(counted()).toBe(1);
      expect(() => {
        sessions.dismiss(id, theirs);
      }).toThrow();
      sessions.dismiss(id, mine);
      expect(counted()).toBe(0);
      sessions.hookEvent(launchId, { name: "PermissionRequest", agent: "helper" }, null);
      expect(counted()).toBe(0);
      sessions.hookEvent(launchId, { name: "PostToolUse", agent: "" }, null);
      sessions.hookEvent(launchId, { name: "PostToolUse", agent: "helper" }, null);
      sessions.hookEvent(launchId, { name: "PermissionRequest", agent: "" }, null);
      expect(counted()).toBe(1);
    });

    it("answers on a click whose release lands where it was pressed, never on a drag", async () => {
      const { id, latest, write, hook } = await started();
      const asking = { id, status: "needs-you", failure: null, hooksOff: false, reported: false };
      hook({ name: "PermissionRequest", agent: "" });
      for (const data of ["\u001b[<0;4;9M", "\u001b[<32;5;9M", "\u001b[<0;5;9m"]) await write(data);
      await write("\u001b[<0;6;9m");
      await vi.advanceTimersByTimeAsync(200);
      expect(latest()).toEqual(asking);
      await write("\u001b[<0;4;9M");
      await write("\u001b[<0;4;9m");
      await vi.advanceTimersByTimeAsync(200);
      expect(latest()).toEqual({ ...asking, status: "working" });
    });

    it("rests once a turn stays quiet after an interrupt, and a tool finishing waits it out", async () => {
      const { id, latest, write, hook } = await started();
      hook({ name: "UserPromptSubmit" });
      await write("\u0003");
      await vi.advanceTimersByTimeAsync(interruptQuietMs - 1000);
      hook({ name: "PostToolUse", agent: "" });
      await vi.advanceTimersByTimeAsync(interruptQuietMs - 1000);
      expect(latest()).toEqual({
        id,
        status: "working",
        failure: null,
        hooksOff: false,
        reported: false,
      });
      await vi.advanceTimersByTimeAsync(1000);
      expect(latest()).toEqual({
        id,
        status: "idle",
        failure: null,
        hooksOff: false,
        reported: false,
      });
    });

    it("keeps working through an Escape while Claude Code keeps drawing, and rests once it stops", async () => {
      const { id, latest, write, hook } = await started();
      hook({ name: "UserPromptSubmit" });
      await write("\u001b");
      for (let tick = 0; tick < 40; tick += 1) {
        ptys[0]?.print("spinning");
        await vi.advanceTimersByTimeAsync(250);
      }
      expect(latest()).toEqual({
        id,
        status: "working",
        failure: null,
        hooksOff: false,
        reported: false,
      });
      await vi.advanceTimersByTimeAsync(interruptQuietMs * 2);
      expect(latest()).toEqual({
        id,
        status: "idle",
        failure: null,
        hooksOff: false,
        reported: false,
      });
    });

    it("rests a denied or cancelled question once Claude Code reports the interrupt and stops drawing", async () => {
      const { latest, write, hook } = await started();
      for (const keys of [["4"], ["\u0003", "\u0003"]]) {
        hook({ name: "UserPromptSubmit" });
        hook({ name: "PermissionRequest", agent: "" });
        for (const key of keys) await write(key);
        hook({ name: "Interrupt" });
        await vi.advanceTimersByTimeAsync(200);
        expect(latest()).toMatchObject({ status: "working" });
        await vi.advanceTimersByTimeAsync(interruptQuietMs);
        expect(latest()).toMatchObject({ status: "idle" });
      }
    });

    it("keeps working when a queued message starts a turn right after the interrupt", async () => {
      const { latest, hook } = await started();
      hook({ name: "UserPromptSubmit" });
      hook({ name: "Interrupt" });
      for (let tick = 0; tick < 40; tick += 1) {
        ptys[0]?.print("spinning");
        await vi.advanceTimersByTimeAsync(250);
      }
      expect(latest()).toMatchObject({ status: "working" });
      hook({ name: "Stop" });
      await vi.advanceTimersByTimeAsync(interruptQuietMs * 2);
      expect(latest()).toMatchObject({ status: "done" });
    });

    it("keeps working when a hook follows the interrupt", async () => {
      const { id, latest, write, hook } = await started();
      hook({ name: "UserPromptSubmit" });
      await write("\u001b");
      hook({ name: "UserPromptSubmit" });
      await vi.advanceTimersByTimeAsync(interruptQuietMs * 2);
      expect(latest()).toEqual({
        id,
        status: "working",
        failure: null,
        hooksOff: false,
        reported: false,
      });
    });

    it("counts for quitting the sessions mid-task and those whose hooks are off, never idle or done ones", async () => {
      const listener = fakeListener();
      const sessions = create({ listener });
      const { mine } = owners();
      for (const index of [1, 2, 3, 4, 5, 6]) {
        await sessions.handlers["terminal.start"]({ id: terminalId(index), ...size }, mine);
      }
      const launch = (index: number) => listener.open.mock.calls[index]?.[0] ?? "";
      expect(sessions.quitStates()).toEqual({ sessions: 6, midTask: 0, unseen: 0, lost: 0 });
      sessions.hookEvent(launch(0), { name: "UserPromptSubmit" }, null);
      sessions.hookEvent(launch(1), { name: "PermissionRequest", agent: "" }, null);
      sessions.hookEvent(launch(2), { name: "Stop" }, null);
      sessions.hookEvent(launch(3), { name: "UserPromptSubmit" }, null);
      ptys[3]?.exit(0);
      expect(sessions.quitStates()).toEqual({ sessions: 5, midTask: 2, unseen: 0, lost: 0 });
      await sessions.handlers["terminal.write"]({ id: terminalId(5), data: "o" }, mine);
      await sessions.handlers["terminal.write"]({ id: terminalId(5), data: "\r" }, mine);
      for (let tick = 0; tick <= hooksOffAfterMs / 500; tick += 1) {
        ptys[4]?.print("spinning");
        await vi.advanceTimersByTimeAsync(500);
      }
      expect(sessions.quitStates()).toEqual({ sessions: 5, midTask: 2, unseen: 1, lost: 0 });
      const closing = (index: number) => sessions.closeState(terminalId(index), mine);
      expect(closing(1)).toEqual({ midTask: true, unseen: false });
      expect(closing(2)).toEqual({ midTask: true, unseen: false });
      expect(closing(3)).toEqual({ midTask: false, unseen: false });
      expect(closing(4)).toBeUndefined();
      expect(closing(5)).toEqual({ midTask: false, unseen: true });
      expect(closing(6)).toEqual({ midTask: false, unseen: false });
    });

    it("never sets a status or says hooks are off for a shell that prints after Enter", async () => {
      const sessions = create({ listener: fakeListener() });
      const { mine, sent } = owners();
      await sessions.handlers["terminal.start"]({ id: terminalId(1), ...shell }, mine);
      await sessions.handlers["terminal.write"]({ id: terminalId(1), data: "make" }, mine);
      await sessions.handlers["terminal.write"]({ id: terminalId(1), data: "\r" }, mine);
      for (let tick = 0; tick <= hooksOffAfterMs / 500; tick += 1) {
        ptys[0]?.print("building");
        await vi.advanceTimersByTimeAsync(500);
      }
      expect(sent.mock.calls.filter(([, event]) => event === "sessions.status")).toEqual([]);
      expect(sessions.quitStates()).toEqual({ sessions: 1, midTask: 0, unseen: 0, lost: 0 });
    });

    it("tells a close nothing about another page's session, and that one still starting can't be seen", async () => {
      const sessions = create({ listener: fakeListener() });
      const { mine, theirs } = owners();
      const starting = sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
      expect(sessions.closeState(terminalId(1), mine)).toEqual({ midTask: false, unseen: true });
      expect(sessions.quitStates()).toEqual({ sessions: 1, midTask: 0, unseen: 1, lost: 0 });
      await starting;
      expect(sessions.quitStates()).toEqual({ sessions: 1, midTask: 0, unseen: 0, lost: 0 });
      expect(sessions.closeState(terminalId(1), mine)).toEqual({ midTask: false, unseen: false });
      expect(sessions.closeState(terminalId(1), theirs)).toBeUndefined();
    });

    it("counts a session launched without a hook listener as unseen from its first moment", async () => {
      const sessions = create();
      const { mine } = owners();
      await sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
      expect(sessions.quitStates()).toEqual({ sessions: 1, midTask: 0, unseen: 1, lost: 0 });
    });

    it("says hooks are off when Claude Code works on a first message without any hook", async () => {
      const { id, latest } = await started("fix the greeting");
      await vi.advanceTimersByTimeAsync(outputGapMs * 2);
      ptys[0]?.print("Do you trust this folder");
      await vi.advanceTimersByTimeAsync(outputGapMs + 1);
      for (let tick = 0; tick <= hooksOffAfterMs / 500 + 1; tick += 1) {
        ptys[0]?.print("spinning");
        await vi.advanceTimersByTimeAsync(500);
      }
      expect(latest()).toEqual({
        id,
        status: "idle",
        failure: null,
        hooksOff: true,
        reported: false,
      });
    });

    it("never says hooks are off once a hook other than a prompt has arrived", async () => {
      const { latest, write, hook } = await started();
      hook({ name: "Notification", type: "idle_prompt", agent: null });
      await write("o");
      await write("\r");
      for (let tick = 0; tick <= hooksOffAfterMs / 500 + 1; tick += 1) {
        ptys[0]?.print("spinning");
        await vi.advanceTimersByTimeAsync(500);
      }
      expect(latest()).toBeUndefined();
    });

    it("says hooks are off once Claude Code works on after Enter without any hook", async () => {
      const { id, latest, write, hook } = await started();
      await write("\r");
      ptys[0]?.print("Do you trust this folder");
      await vi.advanceTimersByTimeAsync(outputGapMs + 1);
      ptys[0]?.print("Welcome");
      await vi.advanceTimersByTimeAsync(hooksOffAfterMs);
      ptys[0]?.print("> ");
      expect(latest()).toBeUndefined();
      await write("/");
      await write("\u001b");
      await write("\r");
      for (let tick = 0; tick <= hooksOffAfterMs / 500; tick += 1) {
        ptys[0]?.print("compacting");
        await vi.advanceTimersByTimeAsync(500);
      }
      expect(latest()).toBeUndefined();
      await write("o");
      await write("\r");
      for (let tick = 0; tick <= hooksOffAfterMs / 500; tick += 1) {
        ptys[0]?.print("spinning");
        await vi.advanceTimersByTimeAsync(500);
      }
      expect(latest()).toEqual({
        id,
        status: "idle",
        failure: null,
        hooksOff: true,
        reported: false,
      });
      hook({ name: "UserPromptSubmit" });
      await vi.advanceTimersByTimeAsync(200);
      expect(latest()).toEqual({
        id,
        status: "working",
        failure: null,
        hooksOff: false,
        reported: false,
      });
    });

    it("paces a flood of input and refuses a write while another one waits", async () => {
      const { write } = await started();
      const chunk = "x".repeat(65_536);
      for (let index = 0; index < writeCharsPerSecond / chunk.length; index += 1)
        await write(chunk);
      const waiting = write(chunk);
      await expect(write("y")).rejects.toMatchObject({ code: "limit" });
      expect(ptys[0]?.write).toHaveBeenCalledTimes(16);
      await vi.advanceTimersByTimeAsync(100);
      await waiting;
      expect(ptys[0]?.write).toHaveBeenCalledTimes(17);
    });
  });

  it("refuses write, resize and close from a page that does not own the terminal", async () => {
    const { handlers } = create();
    const { mine, theirs } = owners();
    await handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    const id = terminalId(1);
    await expect(handlers["terminal.write"]({ id, data: "x" }, theirs)).rejects.toMatchObject({
      code: "not-found",
    });
    await expect(
      handlers["terminal.resize"]({ id, cols: 90, rows: 30 }, theirs),
    ).rejects.toMatchObject({ code: "not-found" });
    await expect(handlers["terminal.close"]({ id }, theirs)).rejects.toMatchObject({
      code: "not-found",
    });
    await expect(handlers["terminal.ack"]({ id, chars: 10 }, theirs)).rejects.toMatchObject({
      code: "not-found",
    });
    await expect(
      handlers["terminal.ack"]({ id: terminalId(2), chars: 10 }, mine),
    ).rejects.toMatchObject({ code: "not-found" });
    expect(ptys[0]?.write).not.toHaveBeenCalled();
    expect(ptys[0]?.kill).not.toHaveBeenCalled();
  });

  it("kills a page's terminals when the page is gone, and never spawns one still starting", async () => {
    const listener = fakeListener();
    const { handlers } = create({ listener });
    const { pages, first, mine } = owners();
    await handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    const starting = handlers["terminal.start"]({ id: terminalId(2), ...size }, mine);
    pages.end(first);
    await starting;
    expect(ptys).toHaveLength(1);
    expect(ptys[0]?.kill).toHaveBeenCalledTimes(1);
    const launches = listener.open.mock.calls.map(([launchId]) => launchId);
    expect(listener.close.mock.calls.map(([launchId]) => launchId)).toEqual(launches.slice(1));
    for (const launchId of launches.slice(1)) {
      expect(await exists(join(home, "sessions", `${launchId}.json`))).toBe(false);
    }
  });

  it("tells the page when quitting ends a start before it spawns", async () => {
    const sessions = create();
    const { mine, sent } = owners();
    const starting = sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    await sessions.closeAll();
    await starting;
    expect(ptys).toHaveLength(0);
    expect(sent).toHaveBeenCalledWith(expect.anything(), "terminal.exit", {
      id: terminalId(1),
      exitCode: 0,
      ending: "ended",
    });
  });

  it("changes no resume record once quitting has begun, so the saved record is the last one", async () => {
    const listener = fakeListener();
    const last = fakeLast();
    const sessions = create({ listener, last });
    const { mine } = owners();
    await sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    const launchId = listener.open.mock.calls[0]?.[0] ?? "";
    const quitting = sessions.closeAll();
    sessions.hookEvent(launchId, { name: "UserPromptSubmit" }, null);
    ptys[0]?.exit(0, 1);
    await quitting;
    expect(last.set).not.toHaveBeenCalled();
  });

  it("tells the page when an archive ends a start before it spawns", async () => {
    const pending = Promise.withResolvers<string | undefined>();
    const last = fakeLast();
    last.get.mockImplementation(() => pending.promise);
    const sessions = create({ last });
    const { mine, sent } = owners();
    const starting = sessions.handlers["terminal.start"](
      { id: terminalId(1), ...size, resume: true },
      mine,
    );
    await vi.waitFor(() => {
      expect(last.get).toHaveBeenCalled();
    });
    expect(sessions.sessionsInside.countInside(folders.get("main") ?? "")).toBe(1);
    const stopping = sessions.sessionsInside.stopInside(folders.get("main") ?? "");
    pending.resolve(recorded);
    await starting;
    await stopping;
    expect(ptys).toHaveLength(0);
    expect(sent).toHaveBeenCalledWith(expect.anything(), "terminal.exit", {
      id: terminalId(1),
      exitCode: 0,
      ending: "ended",
    });
  });

  it("cancels a start closed by its own page, so the same id starts again", async () => {
    const { handlers } = create();
    const { mine } = owners();
    const id = terminalId(1);
    const starting = handlers["terminal.start"]({ id, ...size }, mine);
    await handlers["terminal.close"]({ id }, mine);
    await starting;
    expect(ptys).toHaveLength(0);
    await handlers["terminal.start"]({ id, ...size }, mine);
    expect(ptys).toHaveLength(1);
  });

  it("tells a page nothing about a launch it closed itself, so a remount with the same id keeps its session", async () => {
    const { handlers } = create({ listener: fakeListener(), last: fakeLast(recorded) });
    const { mine, sent } = owners();
    const id = terminalId(1);
    const request = { id, ...size, resume: true };
    const starting = handlers["terminal.start"](request, mine);
    await handlers["terminal.close"]({ id }, mine);
    const again = handlers["terminal.start"](request, mine);
    await starting;
    await again;
    expect(ptys).toHaveLength(1);
    await handlers["terminal.close"]({ id }, mine);
    ptys[0]?.exit(0, 1);
    await handlers["terminal.start"](request, mine);
    expect(ptys).toHaveLength(2);
    expect(sent).not.toHaveBeenCalledWith(expect.anything(), "terminal.exit", expect.anything());
    expect(sent).not.toHaveBeenCalledWith(expect.anything(), "sessions.status", expect.anything());
  });

  it("frees the id when Claude Code exits on its own", async () => {
    const { handlers } = create();
    const { mine } = owners();
    const id = terminalId(1);
    await handlers["terminal.start"]({ id, ...size }, mine);
    ptys[0]?.exit(0);
    await handlers["terminal.start"]({ id, ...size }, mine);
    expect(ptys).toHaveLength(2);
  });

  it("answers a root with its owner only while the session runs", async () => {
    const sessions = create();
    const { mine } = owners();
    const before = Date.now();
    const starting = sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    expect(sessions.roots()).toEqual([]);
    await starting;
    const [running] = sessions.roots();
    expect(sessions.roots()).toHaveLength(1);
    expect(running?.owner).toBe(mine);
    expect(running?.root).toMatchObject({ session: terminalId(1), workspace: main, pid: 4101 });
    expect(running?.root.spawnedAt).toBeGreaterThanOrEqual(before);
    ptys[0]?.exit(0);
    expect(sessions.roots()).toEqual([]);
    await sessions.handlers["terminal.start"]({ id: terminalId(2), ...size }, mine);
    expect(sessions.roots()).toHaveLength(1);
    await sessions.handlers["terminal.close"]({ id: terminalId(2) }, mine);
    expect(sessions.roots()).toEqual([]);
  });

  it("starts Claude Code when its version check could not answer", async () => {
    vi.mocked(launchableClaude).mockResolvedValueOnce({ state: "broken" });
    const { handlers } = create({ listener: fakeListener() });
    const { mine } = owners();
    await handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    expect(spawnPty).toHaveBeenCalledTimes(1);
  });

  it("never runs a Claude Code older than Satellite needs", async () => {
    vi.mocked(launchableClaude).mockResolvedValueOnce({
      state: "too-old",
      version: "2.1.10",
      minimum: "2.1.78",
    });
    const { handlers } = create({ listener: fakeListener() });
    const { mine } = owners();
    await expect(
      handlers["terminal.start"]({ id: terminalId(1), ...size }, mine),
    ).rejects.toMatchObject({
      code: "tool-missing",
      message:
        "Claude Code 2.1.10 is older than the 2.1.78 Satellite needs. Update it, then start it again.",
    });
    expect(spawnPty).not.toHaveBeenCalled();
  });

  it.each<[string, (terminal: Terminal) => Terminal]>([
    ["a start that fails", (terminal) => ({ ...terminal, started: Promise.resolve(false) })],
    [
      "a terminal process that can't fork",
      () => {
        throw new Error("the terminal process could not start");
      },
    ],
  ])("answers %s with a sentence the user can act on and frees the id", async (_, fail) => {
    const listener = fakeListener();
    const { handlers } = create({ listener });
    const { mine } = owners();
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const usual = spawnPty.getMockImplementation();
    spawnPty.mockImplementationOnce((options) => {
      if (usual === undefined) throw new Error("no terminal to start");
      const terminal = usual(options);
      ptys = [];
      return fail(terminal);
    });
    const id = terminalId(1);
    const failed = handlers["terminal.start"]({ id, ...size }, mine);
    await expect(failed).rejects.toMatchObject({ code: "failed" });
    await expect(failed).rejects.toThrow("Claude Code couldn't start. Nothing in your project");
    logged.mockRestore();
    const launchId = listener.open.mock.calls[0]?.[0] ?? "";
    expect(listener.close).toHaveBeenCalledWith(launchId);
    expect(await exists(join(home, "sessions", `${launchId}.json`))).toBe(false);
    await handlers["terminal.start"]({ id, ...size }, mine);
    expect(ptys).toHaveLength(1);
  });

  it("closeAll waits until every terminal has been ended", async () => {
    const sessions = create();
    const { mine } = owners();
    await sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    let finishKill: () => void = () => undefined;
    ptys[0]?.kill.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishKill = () => {
            ptys[0]?.exit(0, 1);
            resolve();
          };
        }),
    );
    let closed = false;
    const closing = sessions.closeAll().then(() => {
      closed = true;
    });
    await Promise.resolve();
    expect(closed).toBe(false);
    finishKill();
    await closing;
    expect(closed).toBe(true);
  });

  it("quits only after a kill at its worst case, with no exit reported, has released the launch", async () => {
    const listener = fakeListener();
    const sessions = create({ listener });
    const { mine } = owners();
    await sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    const launchId = listener.open.mock.calls[0]?.[0] ?? "";
    const settingsFile = join(home, "sessions", `${launchId}.json`);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], fakeNodeBuiltins: true });
    try {
      ptys[0]?.kill.mockImplementation(() => delay(ptyConnectBoundMs + treeKillBoundMs));
      const quit = { closed: false };
      const closing = sessions.closeAll().then(() => {
        quit.closed = true;
      });
      const endChainMs = ptyConnectBoundMs + treeKillBoundMs + exitGraceMs;
      await vi.advanceTimersByTimeAsync(endChainMs - 1);
      expect(quit.closed).toBe(false);
      expect(listener.close).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await closing;
      expect(quit.closed).toBe(true);
      expect(endChainMs).toBeLessThan(quitBoundMs);
    } finally {
      vi.useRealTimers();
    }
    expect(listener.close).toHaveBeenCalledWith(launchId);
    expect(await exists(settingsFile)).toBe(false);
  });

  it("keeps the listener until every claude it configured has exited", async () => {
    const listener = fakeListener();
    const sessions = create({ listener });
    const { mine } = owners();
    await sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    await sessions.handlers["terminal.start"]({ id: terminalId(2), ...size }, mine);
    ptys[0]?.kill.mockImplementation(() => {
      ptys[0]?.exit(0, 1);
      return Promise.resolve();
    });
    await sessions.closeAll();
    expect(listener.stop).not.toHaveBeenCalled();
    ptys[1]?.exit(0, 9);
    await vi.waitFor(() => {
      expect(listener.stop).toHaveBeenCalledTimes(1);
    });
  });

  it("waits for the whole process tree to end, not only for claude to exit", async () => {
    const sessions = create();
    const { mine } = owners();
    await sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    const treeEnded = Promise.withResolvers<undefined>();
    ptys[0]?.kill.mockImplementation(() => {
      ptys[0]?.exit(0, 1);
      return treeEnded.promise;
    });
    let closed = false;
    const closing = sessions.closeAll().then(() => {
      closed = true;
    });
    await delay(50);
    expect(closed).toBe(false);
    treeEnded.resolve(undefined);
    await closing;
  });

  it("refuses a duplicate id and a seventeenth terminal counted across pages", async () => {
    const { handlers } = create();
    const { mine, theirs } = owners();
    for (let index = 1; index <= 16; index += 1) {
      const owner = index % 2 === 0 ? mine : theirs;
      await handlers["terminal.start"]({ id: terminalId(index), ...size }, owner);
    }
    await expect(
      handlers["terminal.start"]({ id: terminalId(1), ...size }, mine),
    ).rejects.toMatchObject({ code: "invalid-request" });
    await expect(
      handlers["terminal.start"]({ id: terminalId(17), ...size }, mine),
    ).rejects.toMatchObject({ code: "limit" });
  });

  it("lets a start at the limit wait for a terminal Satellite is ending", async () => {
    const { handlers } = create();
    const { mine } = owners();
    for (let index = 1; index <= 16; index += 1) {
      await handlers["terminal.start"]({ id: terminalId(index), ...size }, mine);
    }
    await handlers["terminal.close"]({ id: terminalId(1) }, mine);
    await expect(
      handlers["terminal.start"]({ id: terminalId(17), ...size }, mine),
    ).resolves.toBeDefined();
    expect(ptys).toHaveLength(17);
  });

  it("asks about, and never starts, a session closed while its start waits at the limit", async () => {
    const sessions = create();
    const { handlers } = sessions;
    const { mine } = owners();
    for (let index = 1; index <= 16; index += 1) {
      await handlers["terminal.start"]({ id: terminalId(index), ...size }, mine);
    }
    await handlers["terminal.close"]({ id: terminalId(1) }, mine);
    const starting = handlers["terminal.start"]({ id: terminalId(17), ...size }, mine);
    expect(sessions.closeState(terminalId(17), mine)).toEqual({ midTask: false, unseen: true });
    const before = sessions.quitStates();
    await handlers["terminal.close"]({ id: terminalId(17) }, mine);
    await starting;
    expect(ptys).toHaveLength(16);
    expect(sessions.closeState(terminalId(17), mine)).toBeUndefined();
    const { sessions: left, unseen } = sessions.quitStates();
    expect(before).toMatchObject({ sessions: left + 1, unseen: unseen + 1 });
  });

  it("refuses a flood of starts at once instead of letting them all wait", async () => {
    const { handlers } = create();
    const { mine } = owners();
    for (let index = 1; index <= 16; index += 1) {
      await handlers["terminal.start"]({ id: terminalId(index), ...size }, mine);
    }
    await handlers["terminal.close"]({ id: terminalId(1) }, mine);
    const waiting = Array.from({ length: 17 }, (_, index) =>
      handlers["terminal.start"]({ id: terminalId(index + 17), ...size }, mine),
    );
    const settledWaiting = Promise.allSettled(waiting);
    await expect(
      handlers["terminal.start"]({ id: terminalId(34), ...size }, mine),
    ).rejects.toMatchObject({ code: "limit" });
    expect(ptys).toHaveLength(16);
    await settledWaiting;
    expect(ptys).toHaveLength(17);
  });

  it("never starts more than the limit when starts arrive together", async () => {
    const { handlers } = create();
    const { mine } = owners();
    const starts = await Promise.allSettled(
      Array.from({ length: 18 }, (_, index) =>
        handlers["terminal.start"]({ id: terminalId(index + 1), ...size }, mine),
      ),
    );
    expect(starts.filter(({ status }) => status === "rejected")).toHaveLength(2);
    expect(ptys).toHaveLength(16);
  });

  it("starts nothing for a page that is gone while its start waits at the limit", async () => {
    const { handlers } = create();
    const { pages, first, mine } = owners();
    for (let index = 1; index <= 16; index += 1) {
      await handlers["terminal.start"]({ id: terminalId(index), ...size }, mine);
    }
    await handlers["terminal.close"]({ id: terminalId(1) }, mine);
    const starting = handlers["terminal.start"]({ id: terminalId(17), ...size }, mine);
    pages.end(first);
    await expect(starting).rejects.toMatchObject({ code: "failed" });
    expect(ptys).toHaveLength(16);
  });

  it("counts a terminal that is still being killed against the limit", async () => {
    const { handlers } = create();
    const { mine } = owners();
    for (let index = 1; index <= 16; index += 1) {
      await handlers["terminal.start"]({ id: terminalId(index), ...size }, mine);
    }
    ptys[0]?.kill.mockImplementation(() => new Promise<void>(() => undefined));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], fakeNodeBuiltins: true });
    try {
      await handlers["terminal.close"]({ id: terminalId(1) }, mine);
      const refused = expect(
        handlers["terminal.start"]({ id: terminalId(17), ...size }, mine),
      ).rejects.toMatchObject({ code: "limit" });
      await vi.advanceTimersByTimeAsync(quitBoundMs);
      await refused;
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses a new terminal once quitting has begun", async () => {
    const sessions = create();
    const { mine } = owners();
    await sessions.closeAll();
    await expect(
      sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine),
    ).rejects.toMatchObject({ code: "failed" });
    expect(ptys).toHaveLength(0);
  });

  it("stops only the terminals running inside a folder", async () => {
    const sessions = create();
    const { mine } = owners();
    const workspace = folders.get(otherWorkspace) ?? "";
    await sessions.handlers["terminal.start"](
      { id: terminalId(1), ...size, workspace: other },
      mine,
    );
    await sessions.handlers["terminal.start"]({ id: terminalId(2), ...size }, mine);
    ptys[0]?.kill.mockImplementation(() => {
      ptys[0]?.exit(0, 1);
      return Promise.resolve();
    });
    expect(sessions.sessionsInside.countInside(workspace)).toBe(1);
    await sessions.sessionsInside.stopInside(workspace);
    expect(ptys[0]?.kill).toHaveBeenCalledTimes(1);
    expect(ptys[1]?.kill).not.toHaveBeenCalled();
    expect(sessions.sessionsInside.countInside(workspace)).toBe(0);
    expect(sessions.sessionsInside.countInside(folders.get("main") ?? "")).toBe(1);
  });

  it("stops a project's sessions, never those of another project inside its folder", async () => {
    const sessions = create();
    const { mine } = owners();
    const inner = { projectId: terminalId(700), workspace: terminalId(701) };
    folders.set(inner.workspace, join(folders.get("main") ?? "", "inner"));
    await sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    await sessions.handlers["terminal.start"](
      { id: terminalId(2), ...size, workspace: other },
      mine,
    );
    await sessions.handlers["terminal.start"](
      { id: terminalId(3), ...size, workspace: inner },
      mine,
    );
    for (const pty of ptys) {
      pty.kill.mockImplementation(() => {
        pty.exit(0, 1);
        return Promise.resolve();
      });
    }
    expect(sessions.sessionsInside.countInside(folders.get("main") ?? "")).toBe(2);
    expect(await sessions.stopProject(projectId)).toBe(true);
    expect(ptys.map(({ kill }) => kill.mock.calls.length)).toEqual([1, 1, 0]);
  });

  it("stops a project's start whose folder is still being checked, before it spawns", async () => {
    const sessions = create();
    const { mine } = owners();
    const starting = sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    expect(sessions.sessionsInside.countInside(folders.get("main") ?? "")).toBe(0);
    expect(await sessions.stopProject(projectId)).toBe(true);
    await starting;
    expect(ptys).toHaveLength(0);
  });

  it("never holds a removal back for a start that stalls before its process, which never spawns", async () => {
    const pending = Promise.withResolvers<string | undefined>();
    const last = fakeLast();
    last.get.mockImplementation(() => pending.promise);
    const sessions = create({ last });
    const { mine } = owners();
    const starting = sessions.handlers["terminal.start"](
      { id: terminalId(1), ...size, resume: true },
      mine,
    );
    await vi.waitFor(() => {
      expect(last.get).toHaveBeenCalled();
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], fakeNodeBuiltins: true });
    try {
      const stopping = sessions.stopProject(projectId);
      await vi.advanceTimersByTimeAsync(quitBoundMs);
      expect(await stopping).toBe(true);
    } finally {
      vi.useRealTimers();
    }
    pending.resolve(recorded);
    await starting;
    expect(ptys).toHaveLength(0);
  });

  it("never confirms a removal while a process has not ended", async () => {
    const sessions = create();
    const { mine } = owners();
    await sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], fakeNodeBuiltins: true });
    try {
      const stopping = sessions.stopProject(projectId);
      await vi.advanceTimersByTimeAsync(quitBoundMs);
      expect(await stopping).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("counts and waits for a terminal in a folder that is still being ended", async () => {
    const sessions = create();
    const { mine } = owners();
    const workspace = folders.get(otherWorkspace) ?? "";
    await sessions.handlers["terminal.start"](
      { id: terminalId(1), ...size, workspace: other },
      mine,
    );
    const killed = Promise.withResolvers<undefined>();
    ptys[0]?.kill.mockImplementation(() => killed.promise);
    await sessions.handlers["terminal.close"]({ id: terminalId(1) }, mine);
    expect(sessions.sessionsInside.countInside(workspace)).toBe(1);
    let stopped = false;
    const stopping = sessions.sessionsInside.stopInside(workspace).then(() => {
      stopped = true;
    });
    await delay(50);
    expect(stopped).toBe(false);
    ptys[0]?.exit(0, 1);
    killed.resolve(undefined);
    await stopping;
    expect(sessions.sessionsInside.countInside(workspace)).toBe(0);
  });

  describe("with a lost terminal process", () => {
    const exits = (sent: ReturnType<typeof owners>["sent"]) =>
      sent.mock.calls.flatMap(([, event, payload]) => (event === "terminal.exit" ? [payload] : []));

    it("holds the conversation, drops its hooks and settings file, and keeps its record", async () => {
      const listener = fakeListener();
      const last = fakeLast(recorded);
      const sessions = create({ listener, last });
      const { mine, sent } = owners();
      await sessions.handlers["terminal.start"]({ id: terminalId(1), ...size, resume: true }, mine);
      const launchId = listener.open.mock.calls[0]?.[0] ?? "";
      ptys[0]?.lose();
      sessions.hookEvent(launchId, { name: "UserPromptSubmit" }, otherWorkspace);
      expect(listener.close).toHaveBeenCalledWith(launchId);
      expect(exits(sent)).toEqual([{ id: terminalId(1), exitCode: 1, ending: "unexpected" }]);
      expect(last.hold).toHaveBeenCalledWith(
        expect.objectContaining({ launch: ptys[0]?.launch, sessionId: recorded, pid: 4101 }),
      );
      expect(last.forget).not.toHaveBeenCalled();
      expect(last.set).not.toHaveBeenCalled();
      expect(sessions.roots()).toEqual([]);
      expect(sessions.quitStates()).toEqual({ sessions: 1, midTask: 0, unseen: 0, lost: 1 });
      await vi.waitFor(async () => {
        expect(await exists(join(home, "sessions", `${launchId}.json`))).toBe(false);
      });
    });

    it("counts a lost shell until it is gone, saves no hold and tells its page once", async () => {
      const last = fakeLast(recorded);
      const sessions = create({ last });
      const { mine, sent } = owners();
      await sessions.handlers["terminal.start"]({ id: terminalId(1), ...shell }, mine);
      const base = folders.get("main") ?? "";
      ptys[0]?.lose();
      expect(sessions.quitStates()).toEqual({ sessions: 1, midTask: 0, unseen: 0, lost: 1 });
      expect(await sessions.sessionsInside.lostInside(base)).toBe(true);
      vi.mocked(isGone).mockReturnValue(true);
      expect(sessions.quitStates()).toEqual({ sessions: 0, midTask: 0, unseen: 0, lost: 0 });
      expect(await sessions.sessionsInside.lostInside(base)).toBe(false);
      expect(exits(sent)).toEqual([{ id: terminalId(1), exitCode: 1, ending: "unexpected" }]);
      expect(last.hold).not.toHaveBeenCalled();
      expect(last.release).not.toHaveBeenCalled();
    });

    it("resumes in no workspace until the process is gone, and starts nothing by itself", async () => {
      const last = fakeLast(recorded);
      const { handlers } = create({ last });
      const { mine } = owners();
      await handlers["terminal.start"]({ id: terminalId(1), ...size, resume: true }, mine);
      ptys[0]?.lose();
      const held = { resumable: false, unconfirmed: "check" };
      expect(await handlers["sessions.resumable"]({ workspace: other }, mine)).toEqual(held);
      await expect(
        handlers["terminal.start"](
          { id: terminalId(2), ...size, workspace: other, resume: true },
          mine,
        ),
      ).rejects.toMatchObject({ code: "refused" });
      expect(endHeld).not.toHaveBeenCalled();
      vi.mocked(isGone).mockReturnValue(true);
      expect(await handlers["sessions.resumable"]({ workspace: main }, mine)).toEqual({
        resumable: true,
        unconfirmed: null,
      });
      expect(last.release).toHaveBeenCalledWith(ptys[0]?.launch);
      expect(ptys).toHaveLength(1);
      await handlers["terminal.start"]({ id: terminalId(3), ...size, resume: true }, mine);
      expect(ptys).toHaveLength(2);
    });

    it("waits for every saved hold of the conversation and says when no id arrived", async () => {
      const last = fakeLast(recorded);
      const saved = {
        launch: terminalId(50),
        sessionId: recorded,
        folder: folders.get("main") ?? "",
        pid: 5001,
        host: 1,
        before: 1,
        after: 1,
        lost: 1,
        timer: 1,
      };
      last.held.mockResolvedValue([saved, { ...saved, launch: terminalId(51), pid: 0 }]);
      vi.mocked(isGone).mockImplementation((pid) => pid === 5001);
      const { handlers } = create({ last });
      const { mine } = owners();
      expect(await handlers["sessions.resumable"]({ workspace: main }, mine)).toEqual({
        resumable: false,
        unconfirmed: "restart",
      });
      await expect(
        handlers["terminal.start"]({ id: terminalId(1), ...size, resume: true }, mine),
      ).rejects.toMatchObject({ code: "refused" });
      expect(last.release.mock.calls).toEqual([[saved.launch], [saved.launch]]);
    });

    it("blocks archive with a saved hold in that folder until its process is gone", async () => {
      const last = fakeLast();
      const folder = folders.get("main") ?? "";
      const saved = {
        launch: terminalId(50),
        sessionId: recorded,
        folder: join(folder, "inner"),
        pid: 5001,
        host: 1,
        before: 1,
        after: 1,
        lost: 1,
        timer: 1,
      };
      last.held.mockResolvedValue([saved]);
      const { sessionsInside } = create({ last });
      expect(await sessionsInside.lostInside(folder)).toBe(true);
      expect(await sessionsInside.lostInside(folders.get(otherWorkspace) ?? "")).toBe(false);
      vi.mocked(isGone).mockReturnValue(true);
      expect(await sessionsInside.lostInside(folder)).toBe(false);
      expect(last.release).toHaveBeenCalledWith(saved.launch);
    });

    it.each([
      ["Claude Code", size],
      ["a shell", shell],
    ])("tries to end a surviving %s twice, 1 and 10 seconds after the loss", async (_, start) => {
      const { handlers } = create();
      const { mine } = owners();
      await handlers["terminal.start"]({ id: terminalId(1), ...start }, mine);
      vi.useFakeTimers({
        toFake: ["setTimeout", "clearTimeout", "hrtime", "Date"],
        fakeNodeBuiltins: true,
      });
      try {
        ptys[0]?.lose();
        await vi.advanceTimersByTimeAsync(999);
        expect(endHeld).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(endHeld).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(9000);
        expect(endHeld).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(endHeld).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it("counts toward the limit and blocks archive without a wait, until gone", async () => {
      const sessions = create();
      const { mine } = owners();
      const folder = folders.get("main") ?? "";
      for (let index = 1; index <= 16; index += 1) {
        await sessions.handlers["terminal.start"]({ id: terminalId(index), ...size }, mine);
      }
      ptys[0]?.lose();
      expect(await sessions.sessionsInside.lostInside(folder)).toBe(true);
      const next = { id: terminalId(17), ...size };
      await expect(sessions.handlers["terminal.start"](next, mine)).rejects.toMatchObject({
        code: "limit",
      });
      vi.mocked(isGone).mockReturnValue(true);
      await sessions.handlers["terminal.start"](next, mine);
      expect(await sessions.sessionsInside.lostInside(folder)).toBe(false);
    });

    it("tells archive when a session is lost while it is being stopped", async () => {
      const sessions = create();
      const { mine, sent } = owners();
      await sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
      ptys[0]?.kill.mockImplementation(() => new Promise<void>(() => undefined));
      const stopping = sessions.sessionsInside.stopInside(folders.get("main") ?? "");
      ptys[0]?.lose();
      expect(await stopping).toBe(false);
      expect(exits(sent)).toEqual([{ id: terminalId(1), exitCode: 1, ending: "ended" }]);
    });
  });

  it("holds what never confirmed its end at quit, and ends the terminal process after that save", async () => {
    const last = fakeLast(recorded);
    const saving = Promise.withResolvers<boolean>();
    last.hold.mockImplementation(() => saving.promise);
    endTerminals.mockReset();
    const sessions = create({ last });
    const { mine } = owners();
    await sessions.handlers["terminal.start"]({ id: terminalId(1), ...size, resume: true }, mine);
    ptys[0]?.kill.mockImplementation(() => new Promise<void>(() => undefined));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], fakeNodeBuiltins: true });
    try {
      const closing = sessions.closeAll();
      await vi.advanceTimersByTimeAsync(quitBoundMs - 1500);
      expect(last.hold).toHaveBeenCalledTimes(1);
      expect(endTerminals).not.toHaveBeenCalled();
      saving.resolve(true);
      await closing;
      expect(endTerminals).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("waits once for a close that gets no answer, and frees it only once it ends", async () => {
    const { handlers } = create({ last: fakeLast(recorded) });
    const { mine } = owners();
    await handlers["terminal.start"]({ id: terminalId(1), ...size, resume: true }, mine);
    ptys[0]?.kill.mockImplementation(() => new Promise<void>(() => undefined));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], fakeNodeBuiltins: true });
    try {
      await handlers["terminal.close"]({ id: terminalId(1) }, mine);
      await vi.advanceTimersByTimeAsync(quitBoundMs);
      expect(await handlers["sessions.resumable"]({ workspace: main }, mine)).toEqual({
        resumable: false,
        unconfirmed: "check",
      });
    } finally {
      vi.useRealTimers();
    }
    ptys[0]?.exit(0);
    expect(await handlers["sessions.resumable"]({ workspace: main }, mine)).toEqual({
      resumable: true,
      unconfirmed: null,
    });
  });

  it("tells its page once when a session that ended without an exit is found gone", async () => {
    const sessions = create();
    const { mine, sent } = owners();
    const folder = folders.get("main") ?? "";
    await sessions.handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], fakeNodeBuiltins: true });
    try {
      const stopping = sessions.sessionsInside.stopInside(folder);
      await vi.advanceTimersByTimeAsync(quitBoundMs);
      expect(await stopping).toBe(false);
    } finally {
      vi.useRealTimers();
    }
    vi.mocked(isGone).mockReturnValue(true);
    expect(await sessions.sessionsInside.lostInside(folder)).toBe(false);
    ptys[0]?.exit(0);
    const exits = () => sent.mock.calls.filter(([, event]) => event === "terminal.exit");
    await vi.waitFor(() => {
      expect(exits()).toHaveLength(1);
    });
    expect(exits()[0]?.[2]).toEqual({ id: terminalId(1), exitCode: 1, ending: "ended" });
  });

  it.each(["close", "quit", "archive"])(
    "ends quietly on %s before the start was sent, and leaves nothing",
    async (by) => {
      const post = vi.fn();
      const unused = vi.fn();
      const client = createTerminals(() => ({
        pid: 4000,
        post,
        onMessage: unused,
        onExit: unused,
        kill: unused,
      }));
      spawnPty.mockImplementationOnce((options) => client.start(options));
      const listener = fakeListener();
      const last = fakeLast();
      const sessions = create({ listener, last });
      const { mine, sent } = owners();
      const folder = folders.get("main") ?? "";
      const logged = vi.spyOn(console, "error");
      const id = terminalId(1);
      const starting = sessions.handlers["terminal.start"]({ id, ...size }, mine);
      await vi.waitFor(() => {
        expect(spawnPty).toHaveBeenCalledTimes(1);
      });
      if (by === "quit") await sessions.closeAll();
      else if (by === "archive")
        expect(await sessions.sessionsInside.stopInside(folder)).toBe(true);
      else await sessions.handlers["terminal.close"]({ id }, mine);
      await expect(starting).resolves.toBeDefined();
      expect(logged).not.toHaveBeenCalled();
      logged.mockRestore();
      const exits = sent.mock.calls.flatMap(([, event, payload]) =>
        event === "terminal.exit" ? [payload] : [],
      );
      expect(exits).toEqual(by === "close" ? [] : [{ id, exitCode: 0, ending: "ended" }]);
      const launchId = listener.open.mock.calls[0]?.[0] ?? "";
      expect(listener.close).toHaveBeenCalledWith(launchId);
      expect(await exists(join(home, "sessions", `${launchId}.json`))).toBe(false);
      expect(sessions.sessionsInside.countInside(folder)).toBe(0);
      expect(last.hold).not.toHaveBeenCalled();
      expect(post).not.toHaveBeenCalled();
    },
  );

  it("never tries to end a session whose launch times are unknown", async () => {
    const usual = spawnPty.getMockImplementation();
    spawnPty.mockImplementationOnce((options) => {
      if (usual === undefined) throw new Error("no terminal to start");
      return { ...usual(options), before: null, after: null };
    });
    const last = fakeLast();
    const { handlers } = create({ last });
    const { mine } = owners();
    await handlers["terminal.start"]({ id: terminalId(1), ...size }, mine);
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "hrtime", "Date"],
      fakeNodeBuiltins: true,
    });
    try {
      ptys[0]?.lose();
      await vi.advanceTimersByTimeAsync(60_000);
    } finally {
      vi.useRealTimers();
    }
    expect(last.hold).toHaveBeenCalledTimes(1);
    expect(endHeld).not.toHaveBeenCalled();
  });

  it("keeps a session open when its start gets no answer, and its record when that start fails late", async () => {
    const last = fakeLast(recorded);
    const answer = Promise.withResolvers<boolean>();
    const usual = spawnPty.getMockImplementation();
    spawnPty.mockImplementationOnce((options) => {
      if (usual === undefined) throw new Error("no terminal to start");
      const terminal = usual(options);
      if (ptys[0] !== undefined) ptys[0].pid = 0;
      return { ...terminal, pid: 0, before: null, after: null, started: answer.promise };
    });
    const sessions = create({ listener: fakeListener(), last });
    const { mine, sent } = owners();
    const logged = vi.spyOn(console, "error").mockReturnValue(undefined);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], fakeNodeBuiltins: true });
    try {
      const starting = sessions.handlers["terminal.start"](
        { id: terminalId(1), ...size, resume: true },
        mine,
      );
      await vi.waitFor(() => {
        expect(ptys).toHaveLength(1);
      });
      await vi.advanceTimersByTimeAsync(startWaitMs);
      await starting;
      expect(sessions.roots()).toEqual([]);
      expect(sessions.quitStates()).toEqual({ sessions: 1, midTask: 0, unseen: 1, lost: 0 });
      expect(sessions.closeState(terminalId(1), mine)).toEqual({ midTask: false, unseen: true });
    } finally {
      vi.useRealTimers();
    }
    answer.resolve(false);
    await vi.waitFor(() => {
      expect(sent).toHaveBeenCalledWith(expect.anything(), "terminal.exit", {
        id: terminalId(1),
        exitCode: 1,
        ending: "unexpected",
      });
    });
    logged.mockRestore();
    expect(last.forget).not.toHaveBeenCalled();
    expect(sessions.quitStates().sessions).toBe(0);
  });
});
