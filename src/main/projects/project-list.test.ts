import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { BridgeOwner } from "../bridge/registry.ts";
import { sessionFolder } from "../sessions/session-folder.ts";
import { workspaceHandlers } from "../workspaces/workspace-handlers.ts";
import { createProjects, parentName, shownFolder, shownProjectName } from "./project-list.ts";
import type { StoredProject, StoredWorkspace } from "./projects-file.ts";
import { deckRef } from "../../shared/deck.ts";
import { prepareDeck } from "../deck/deck.ts";

const owner: BridgeOwner = { id: 1, emit: () => undefined, onGone: () => undefined };
const hung = vi.hoisted(() => {
  const release: (() => void)[] = [];
  return {
    path: "",
    paths: new Set<string>(),
    calls: 0,
    writes: false,
    failWrites: false,
    release,
  };
});
const timers = vi.hoisted(() => ({ instant: true, real: false }));
const git = vi.hoisted(() => {
  const state: {
    ranIn: string[];
    abandon: boolean;
    exits: boolean;
    olderThanNul: boolean;
    held?: Promise<undefined>;
    heldTracking?: Promise<undefined>;
  } = { ranIn: [], abandon: false, exits: false, olderThanNul: false };
  return state;
});
const run = promisify(execFile);
const wholeList = vi.hoisted(() => 1_000_000);

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    stat: (...args: Parameters<typeof actual.stat>) => {
      const path = String(args[0]);
      if (path !== hung.path && !hung.paths.has(path)) return actual.stat(...args);
      hung.calls += 1;
      return new Promise<never>((_resolve, reject) => {
        hung.release.push(() => {
          reject(new Error("the share went away"));
        });
      });
    },
    open: (...args: Parameters<typeof actual.open>) => {
      if (hung.writes && args[1] === "wx") return new Promise<never>(() => undefined);
      if (hung.failWrites && args[1] === "wx") {
        return Promise.reject(new Error("the disk refused the write"));
      }
      return actual.open(...args);
    },
  };
});

vi.mock("../platform/tools.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../platform/tools.ts")>();
  return {
    ...actual,
    runTool: async (...args: Parameters<typeof actual.runTool>) => {
      const [, toolArgs, options] = args;
      if (toolArgs.includes("status")) await git.held;
      if (toolArgs.includes("for-each-ref")) await git.heldTracking;
      if (git.olderThanNul && toolArgs.includes("worktree") && toolArgs.includes("-z")) {
        return Promise.resolve({ exitCode: 129, stdout: "", stderr: "error: unknown switch `z'" });
      }
      if (!git.abandon) return actual.runTool(...args);
      git.ranIn.push([toolArgs, options?.cwd].flat().join(" "));
      const exited = git.exits ? Promise.resolve() : new Promise<void>(() => undefined);
      return Promise.reject(new actual.AbandonedRun("git did not finish in time", exited));
    },
  };
});

vi.mock("../workspaces/repository-config.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../workspaces/repository-config.ts")>()),
  refusePartialClone: () => Promise.resolve(),
}));

vi.mock("../platform/user-environment.ts", () => ({
  userEnvironment: () =>
    Promise.resolve(
      Object.fromEntries(
        Object.entries(process.env).filter(
          (entry): entry is [string, string] => entry[1] !== undefined,
        ),
      ),
    ),
}));

vi.mock("node:timers/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:timers/promises")>();
  return {
    setTimeout: (...args: Parameters<typeof actual.setTimeout>) => {
      if (args[0] === wholeList) return new Promise(() => undefined);
      if (timers.real) return actual.setTimeout(...args);
      return timers.instant
        ? Promise.resolve()
        : new Promise((resolve) => {
            setTimeout(resolve, 200);
          });
    },
  };
});

afterEach(() => {
  timers.instant = true;
  timers.real = false;
  git.abandon = false;
  git.exits = false;
  delete git.held;
  delete git.heldTracking;
  vi.unstubAllEnvs();
});

async function homeWith(paths: string[]): Promise<string> {
  const home = await mkdtemp(join(tmpdir(), "satellite-project-list-"));
  await writeFile(
    join(home, "projects.json"),
    JSON.stringify({ version: 1, projects: paths.map((path) => ({ id: randomUUID(), path })) }),
  );
  return home;
}

function gitEnvironment(config: string): Record<string, string> {
  const kept = Object.entries(process.env).filter(
    (entry): entry is [string, string] =>
      entry[1] !== undefined && !entry[0].toUpperCase().startsWith("GIT_"),
  );
  return { ...Object.fromEntries(kept), GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: "1" };
}

async function repoWithWorkspace(options: { cloned?: boolean } = {}) {
  const base = await realpath(await mkdtemp(join(tmpdir(), "satellite-project-workspaces-")));
  const config = join(base, "gitconfig");
  await writeFile(config, "[user]\n\tname = Satellite Test\n\temail = test@example.invalid\n");
  vi.stubEnv("GIT_CONFIG_GLOBAL", config);
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  const repo = join(base, "repo");
  const home = join(base, "home");
  const gitIn = (folder: string, args: string[]) =>
    run("git", ["-C", folder, ...args], { env: gitEnvironment(config) });
  const first = options.cloned === true ? join(base, "upstream") : repo;
  await mkdir(first);
  await mkdir(home);
  await gitIn(first, ["init", "-q", "-b", "main"]);
  await writeFile(join(first, "a"), "a\n");
  await gitIn(first, ["add", "a"]);
  await gitIn(first, ["commit", "-q", "-m", "one"]);
  if (options.cloned === true) await gitIn(base, ["clone", "-q", first, repo]);
  await gitIn(repo, ["branch", "--no-track", "fix-login", "HEAD"]);
  const folder = join(home, "worktrees", "repo", "fix-login");
  await gitIn(repo, ["worktree", "add", "-q", folder, "fix-login"]);
  const workspace: StoredWorkspace = {
    id: randomUUID(),
    name: "fix-login",
    path: await realpath(folder),
    branch: "fix-login",
  };
  await writeFile(
    join(home, "projects.json"),
    JSON.stringify({
      version: 2,
      projects: [{ id: randomUUID(), path: repo, workspaces: [workspace] }],
    }),
  );
  timers.real = true;
  return { base, home, repo, gitIn, workspace, projects: projectsIn(home) };
}

const storedFile = z.object({
  projects: z.array(z.object({ workspaces: z.array(z.object({ id: z.string() })) })),
});

async function storedWorkspaceIds(home: string): Promise<string[]> {
  const file = storedFile.parse(JSON.parse(await readFile(join(home, "projects.json"), "utf8")));
  return file.projects.flatMap((project) => project.workspaces.map((workspace) => workspace.id));
}

function projectsIn(
  home: string,
  options: Partial<
    Pick<
      Parameters<typeof createProjects>[0],
      "recorded" | "stopSessions" | "stopProject" | "patienceMs"
    >
  > = {},
) {
  return createProjects({
    home,
    chooseFolder: () => Promise.resolve(undefined),
    window: () => undefined,
    stopSessions: () => Promise.resolve(true),
    stopProject: () => Promise.resolve(true),
    forgetLook: () => Promise.resolve(),
    forgetProfile: () => Promise.resolve(),
    settleData: () => Promise.resolve(),
    forgetData: () => Promise.resolve(),
    recorded: () => undefined,
    patienceMs: wholeList,
    ...options,
  });
}

describe("the ids Satellite knows", () => {
  it("are unknown when the list was missing or set aside, so nothing kept for a project is pruned", async () => {
    const home = await mkdtemp(join(tmpdir(), "satellite-known-ids-"));
    expect(await projectsIn(home).knownIds()).toBeUndefined();
    await writeFile(join(home, "projects.json"), "{ cut off");
    expect(await projectsIn(home).knownIds()).toBeUndefined();
    await writeFile(join(home, "projects.json"), JSON.stringify({ version: 2, projects: [] }));
    expect(await projectsIn(home).knownIds()).toEqual(new Set());
  });
});

describe("the Deck and the project store", () => {
  it("is no project, so every Git feature that reads the store refuses it", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "satellite-deck-store-")));
    await prepareDeck(home);
    const { store } = projectsIn(home);
    expect(await store.list()).toEqual([]);
    await expect(sessionFolder(home, store, deckRef)).rejects.toMatchObject({
      code: "not-found",
    });
    const { handlers } = workspaceHandlers({
      home,
      store,
      sessions: {
        countInside: () => 0,
        lostInside: () => Promise.resolve(false),
        stopInside: () => Promise.resolve(true),
      },
      inFront: () => true,
    });
    await expect(
      handlers["workspaces.copy-branch"]({ workspace: deckRef }, owner),
    ).rejects.toMatchObject({ code: "not-found" });
  });
});

describe("parentName, shownProjectName and shownFolder", () => {
  it("never names the user's home folder as a project's parent", () => {
    const home = join(tmpdir(), "home-of-someone");
    expect(parentName(join(home, "app"), home)).toBe("Home");
    expect(parentName(join(home, "work", "app"), home)).toBe("work");
  });

  it("knows the home folder through a link, in any case where case is ignored, and as a project", async () => {
    const base = await realpath(await mkdtemp(join(tmpdir(), "satellite-home-")));
    const real = join(base, "someone");
    await mkdir(join(real, "work"), { recursive: true });
    const linked = join(base, "linked-someone");
    await symlink(real, linked, "junction");
    expect(parentName(join(real, "app"), linked)).toBe("Home");
    expect(parentName(join(real, "work", "app"), linked)).toBe("work");
    expect(shownProjectName(real, linked)).toBe("Home");
    expect(shownProjectName(join(real, "work"), linked)).toBe("work");
    expect(shownFolder(join(real, "work", "app"), linked)).toBe(join("~", "work", "app"));
    expect(shownFolder(real, linked)).toBe("~");
    expect(shownFolder(`${real}-else`, linked)).toBe(`${real}-else`);
    if (process.platform !== "linux") {
      expect(parentName(join(real.toUpperCase(), "app"), linked)).toBe("Home");
      expect(shownFolder(join(real.toUpperCase(), "app"), linked)).toBe(join("~", "app"));
    }
    const gone = join(base, "nobody");
    expect(parentName(join(gone, "app"), gone)).toBe("Home");
    expect(shownProjectName(join(base, "elsewhere"), gone)).toBe("elsewhere");
    await rm(base, { recursive: true, force: true });
  });
});

describe("createProjects", () => {
  it("refuses to add a project over a file a newer Satellite saved, leaving it as it was", async () => {
    const { base, home } = await repoWithWorkspace();
    const other = join(base, "other");
    await mkdir(other);
    await run("git", ["init", "-q", "-b", "main", other]);
    const saved = JSON.stringify({ version: 3, projects: [{ id: randomUUID(), future: true }] });
    await writeFile(join(home, "projects.json"), saved);
    const { handlers } = projectsIn(home);
    await expect(handlers["projects.drop"]({ path: other }, owner)).rejects.toThrow(
      "Your projects were saved by a newer Satellite, so this one won't change them. Open that newer version to add or remove a project.",
    );
    expect(await readFile(join(home, "projects.json"), "utf8")).toBe(saved);
  });

  it("adds no folder a clone still holds", async () => {
    const { base, home } = await repoWithWorkspace();
    const other = join(base, "other");
    await mkdir(other);
    await run("git", ["init", "-q", "-b", "main", other]);
    const { handlers, hold } = projectsIn(home);
    const release = await hold(other);
    await expect(hold(other)).rejects.toThrow("may still be writing");
    await expect(handlers["projects.drop"]({ path: other }, owner)).rejects.toThrow(
      "may still be writing",
    );
    release();
    await expect(handlers["projects.drop"]({ path: other }, owner)).resolves.toBeDefined();
    await rm(other, { recursive: true });
    await expect(hold(other)).rejects.toThrow("already belongs to other");
  });

  it("keeps healthy projects healthy while folders hang, and bounds the hung reads", async () => {
    const base = await mkdtemp(join(tmpdir(), "satellite-project-hung-"));
    const stuck = ["a", "b", "c"].map((name) => join(base, name));
    const healthy = ["d", "e"].map((name) => join(base, name));
    for (const folder of healthy) await mkdir(folder);
    hung.paths = new Set(stuck);
    hung.calls = 0;
    hung.release = [];
    timers.instant = false;
    try {
      const { handlers } = projectsIn(await homeWith([...stuck, ...healthy]));
      const states = async () =>
        (await handlers["projects.list"]({}, owner)).projects.map((project) => project.missing);
      expect(await states()).toEqual(["folder", "folder", "folder", "repository", "repository"]);
      expect(hung.calls).toBe(3);
      for (const release of hung.release.splice(0)) release();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(await states()).toEqual(["folder", "folder", "folder", "repository", "repository"]);
      expect(hung.calls).toBe(5);
    } finally {
      timers.instant = true;
      hung.paths = new Set();
      for (const release of hung.release.splice(0)) release();
    }
  });

  it("answers every other project while one is still read, marks its rows and tells the page once it is read", async () => {
    const { base, home, repo, workspace } = await repoWithWorkspace();
    const slow = join(base, "slow");
    await mkdir(slow);
    const slowWorkspace = { ...workspace, id: randomUUID(), path: join(base, "slow-tree") };
    await writeFile(
      join(home, "projects.json"),
      JSON.stringify({
        version: 2,
        projects: [
          { id: randomUUID(), path: slow, workspaces: [slowWorkspace] },
          { id: randomUUID(), path: repo, workspaces: [workspace] },
        ],
      }),
    );
    hung.paths = new Set([slow]);
    hung.release = [];
    const told = Promise.withResolvers<string>();
    const page: BridgeOwner = { ...owner, emit: told.resolve };
    const { handlers } = projectsIn(home, { patienceMs: 4000 });
    const branches = async (request: { only?: string[] }) =>
      (await handlers["projects.list"](request, page)).projects.map(({ missing, workspaces }) => [
        missing,
        ...workspaces.map(({ key, branch, unread }) => [key, branch, unread]),
      ]);
    const read = [null, ["main", "main", undefined], [workspace.id, "fix-login", undefined]];
    try {
      expect(await branches({})).toEqual([
        [null, ["main", null, true], [slowWorkspace.id, null, true]],
        read,
      ]);
      expect(await storedWorkspaceIds(home)).toEqual([slowWorkspace.id, workspace.id]);
      for (const release of hung.release.splice(0)) release();
      expect(await told.promise).toBe("projects.read");
      expect(await branches({ only: [] })).toEqual([
        ["folder", ["main", null, undefined], [slowWorkspace.id, null, undefined]],
        read,
      ]);
    } finally {
      hung.paths = new Set();
      for (const release of hung.release.splice(0)) release();
    }
  }, 15_000);

  it("reads a project again when it changed during its last read, so no change waits for the next list", async () => {
    const { home, repo, gitIn, projects } = await repoWithWorkspace();
    const [project] = await projects.store.list();
    const told = Promise.withResolvers<string>();
    const page: BridgeOwner = { ...owner, emit: told.resolve };
    const status = Promise.withResolvers<undefined>();
    git.held = status.promise;
    const { handlers } = projectsIn(home, { patienceMs: 100 });
    await handlers["projects.list"]({}, owner);
    await gitIn(repo, ["switch", "-q", "-c", "later"]);
    const only = [project?.id ?? ""];
    expect((await handlers["projects.list"]({ only }, page)).reading).toBe(true);
    status.resolve(undefined);
    await told.promise;
    await vi.waitFor(
      async () => {
        const answer = await handlers["projects.list"]({ only: [] }, owner);
        expect(answer.projects[0]?.workspaces[0]?.branch).toBe("later");
      },
      { timeout: 8000, interval: 100 },
    );
  }, 15_000);

  it("ends a whole list's round while a later change is still read, so a busy project never holds back the schedule", async () => {
    timers.real = true;
    const { projects, home } = await repoWithWorkspace();
    const [project] = await projects.store.list();
    const { handlers } = projectsIn(home, { patienceMs: 100 });
    await handlers["projects.list"]({}, owner);
    await vi.waitFor(
      async () => {
        expect((await handlers["projects.list"]({ only: [] }, owner)).reading).toBe(false);
      },
      { timeout: 8000 },
    );
    const tracking = Promise.withResolvers<undefined>();
    git.heldTracking = tracking.promise;
    const told = Promise.withResolvers<string>();
    const page: BridgeOwner = { ...owner, emit: told.resolve };
    const changed = await handlers["projects.list"]({ only: [project?.id ?? ""] }, page);
    expect(changed.reading).toBe(false);
    tracking.resolve(undefined);
    expect(await told.promise).toBe("projects.read");
  });

  it("ends a whole list's round when its hung project is removed, so the schedule goes on", async () => {
    const { base, home } = await repoWithWorkspace();
    const slow = join(base, "slow");
    await mkdir(slow);
    const id = randomUUID();
    await writeFile(
      join(home, "projects.json"),
      JSON.stringify({ version: 2, projects: [{ id, path: slow, workspaces: [] }] }),
    );
    hung.paths = new Set([slow]);
    hung.release = [];
    const told = vi.fn();
    const page: BridgeOwner = { ...owner, emit: told };
    const { handlers } = projectsIn(home, { patienceMs: 100 });
    try {
      expect((await handlers["projects.list"]({}, page)).reading).toBe(true);
      await handlers["projects.remove"]({ projectId: id }, owner);
      await vi.waitFor(() => {
        expect(told).toHaveBeenCalledWith("projects.read", {});
      });
      expect((await handlers["projects.list"]({ only: [] }, page)).reading).toBe(false);
    } finally {
      hung.paths = new Set();
      for (const release of hung.release.splice(0)) release();
    }
  });

  it("answers an added project before a slow first read ends, so its row never waits to be picked", async () => {
    timers.real = true;
    const { repo } = await repoWithWorkspace();
    const home = await homeWith([]);
    const tracking = Promise.withResolvers<undefined>();
    git.heldTracking = tracking.promise;
    const projects = projectsIn(home, { patienceMs: 100 });
    const added = await projects.add(repo);
    expect(added.workspaces.map(({ key, unread }) => [key, unread])).toEqual([["main", true]]);
    tracking.resolve(undefined);
    await vi.waitFor(
      async () => {
        const { projects: listed } = await projects.handlers["projects.list"]({ only: [] }, owner);
        expect(listed[0]?.workspaces[0]?.branch).toBe("main");
      },
      { timeout: 8000 },
    );
  });

  it("answers an added project with the worktrees its first read took in", async () => {
    const { repo } = await repoWithWorkspace();
    const projects = projectsIn(await homeWith([]));
    expect((await projects.add(repo)).workspaces.map(({ branch }) => branch)).toEqual([
      "main",
      "fix-login",
    ]);
  });

  it("settles a change whose save never finishes, and the next change too", async () => {
    const base = await mkdtemp(join(tmpdir(), "satellite-project-save-"));
    const home = await homeWith([join(base, "a"), join(base, "b")]);
    const { handlers } = projectsIn(home);
    const { projects } = await handlers["projects.list"]({}, owner);
    hung.writes = true;
    try {
      for (const project of projects) {
        await expect(handlers["projects.remove"]({ projectId: project.id }, owner)).rejects.toThrow(
          /^Satellite couldn't save the project list, so [ab] stays\. Anything running there has stopped\.$/,
        );
      }
    } finally {
      hung.writes = false;
    }
  });

  it("starts no new git for a project while an abandoned one is still running", async () => {
    const base = await mkdtemp(join(tmpdir(), "satellite-project-git-"));
    const folder = join(base, "repo");
    await mkdir(join(folder, ".git"), { recursive: true });
    const { handlers } = projectsIn(await homeWith([folder]));
    git.abandon = true;
    git.ranIn = [];
    try {
      for (let refresh = 0; refresh < 3; refresh += 1) {
        await handlers["projects.list"]({}, owner);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(git.ranIn.filter((run) => run.includes(folder))).toHaveLength(1);
    } finally {
      git.abandon = false;
    }
  });

  it("reads a folder that never answers once, however often the list is asked for", async () => {
    const home = await mkdtemp(join(tmpdir(), "satellite-project-list-"));
    hung.path = join(home, "hung");
    hung.calls = 0;
    await writeFile(
      join(home, "projects.json"),
      JSON.stringify({
        version: 1,
        projects: [{ id: "8a6e0804-2bd0-4e1f-9b5a-6b1b6c3c2f10", path: hung.path }],
      }),
    );
    const { handlers } = createProjects({
      home,
      chooseFolder: () => Promise.resolve(undefined),
      window: () => undefined,
      stopSessions: () => Promise.resolve(true),
      stopProject: () => Promise.resolve(true),
      forgetLook: () => Promise.resolve(),
      forgetProfile: () => Promise.resolve(),
      settleData: () => Promise.resolve(),
      forgetData: () => Promise.resolve(),
      recorded: () => undefined,
      patienceMs: wholeList,
    });
    for (let refresh = 0; refresh < 3; refresh += 1) {
      const answer = handlers["projects.list"]({}, owner);
      const { projects } = await answer;
      expect(projects[0]?.missing).toBe("folder");
    }
    expect(hung.calls).toBe(1);
  });

  it("lets workspace requests on a folder that never answers hold one read", async () => {
    const home = await mkdtemp(join(tmpdir(), "satellite-project-list-"));
    const projectId = "8a6e0804-2bd0-4e1f-9b5a-6b1b6c3c2f10";
    hung.path = join(home, "hung");
    hung.calls = 0;
    await writeFile(
      join(home, "projects.json"),
      JSON.stringify({ version: 1, projects: [{ id: projectId, path: hung.path }] }),
    );
    const { store } = projectsIn(home);
    const sessions = {
      countInside: () => 0,
      lostInside: () => Promise.resolve(false),
      stopInside: () => Promise.resolve(true),
    };
    const { handlers } = workspaceHandlers({ home, store, sessions, inFront: () => true });
    const unavailable = {
      code: "refused",
      message: "hung isn't available right now, so Satellite can't make a workspace in it.",
    };
    for (let request = 0; request < 3; request += 1) {
      await expect(handlers["workspaces.prepare"]({ projectId }, owner)).rejects.toMatchObject(
        unavailable,
      );
      await expect(
        handlers["workspaces.create"](
          { operationId: randomUUID(), projectId, name: "fix", start: { kind: "default" } },
          owner,
        ),
      ).rejects.toMatchObject(unavailable);
    }
    expect(hung.calls).toBe(1);
  });

  it("adds one folder at a time and refuses a new add while a folder read never answers", async () => {
    const base = await realpath(await mkdtemp(join(tmpdir(), "satellite-project-add-")));
    hung.path = join(base, "hung");
    await mkdir(hung.path);
    await mkdir(join(base, "home"));
    const { handlers } = createProjects({
      home: join(base, "home"),
      chooseFolder: () => Promise.resolve(base),
      window: () => undefined,
      stopSessions: () => Promise.resolve(true),
      stopProject: () => Promise.resolve(true),
      forgetLook: () => Promise.resolve(),
      forgetProfile: () => Promise.resolve(),
      settleData: () => Promise.resolve(),
      forgetData: () => Promise.resolve(),
      recorded: () => undefined,
    });
    const first = handlers["projects.drop"]({ path: hung.path }, owner);
    const second = handlers["projects.choose"]({}, owner);
    await expect(second).rejects.toThrow("Satellite is still adding the last folder.");
    await expect(first).rejects.toThrow(
      "That folder didn't answer within 6 seconds. Check the drive it's on, then try again.",
    );
    await expect(handlers["projects.drop"]({ path: base }, owner)).rejects.toThrow(
      "Satellite is still waiting on a folder that didn't answer. Try again in a moment.",
    );
  });
  it("lists a workspace with its branch and changed files", async () => {
    const { workspace, projects, repo } = await repoWithWorkspace();
    await writeFile(join(workspace.path, "new"), "new\n");
    const answer = await projects.handlers["projects.list"]({}, owner);
    expect(answer.dropped).toEqual([]);
    expect(answer.projects[0]?.workspaces).toEqual([
      {
        key: "main",
        name: null,
        branch: "main",
        ahead: null,
        behind: null,
        changed: 0,
        outside: false,
        inside: null,
        folder: shownFolder(repo),
      },
      {
        key: workspace.id,
        name: "fix-login",
        branch: "fix-login",
        ahead: null,
        behind: null,
        changed: 1,
        outside: false,
        inside: null,
        folder: shownFolder(workspace.path),
      },
    ]);
  });

  it("lists a workspace made while an older read of its project still runs", async () => {
    const { home, projects } = await repoWithWorkspace();
    const [project] = await projects.store.list();
    if (project === undefined) throw new Error("no project");
    const sessions = {
      countInside: () => 0,
      lostInside: () => Promise.resolve(false),
      stopInside: () => Promise.resolve(true),
    };
    const { handlers } = workspaceHandlers({
      home,
      store: projects.store,
      sessions,
      inFront: () => true,
    });
    const status = Promise.withResolvers<undefined>();
    git.held = status.promise;
    const { workspace } = await handlers["workspaces.create"](
      {
        operationId: randomUUID(),
        projectId: project.id,
        name: "add-search",
        start: { kind: "default" },
      },
      owner,
    );
    const listed = projects.handlers["projects.list"]({}, owner);
    await new Promise((resolve) => setTimeout(resolve, 100));
    status.resolve(undefined);
    const keys = (await listed).projects[0]?.workspaces.map(({ key }) => key);
    expect(keys).toContain(workspace.key);
  });

  it("drops a workspace whose folder was deleted and says why", async () => {
    const { home, workspace, projects } = await repoWithWorkspace();
    await rm(workspace.path, { recursive: true, force: true });
    const answer = await projects.handlers["projects.list"]({}, owner);
    expect(answer.dropped).toEqual([
      "fix-login left repo because its folder was deleted outside Satellite. Git still counts fix-login as checked out there until you run git worktree prune.",
    ]);
    expect(answer.projects[0]?.workspaces.map((view) => view.key)).toEqual(["main"]);
    expect(await storedWorkspaceIds(home)).toEqual([]);
  });

  it("stops the sessions of a workspace it drops, so no claude runs on in a deleted folder", async () => {
    const { home, workspace } = await repoWithWorkspace();
    const stopSessions = vi.fn((folder: string) => {
      expect(folder).toBeTypeOf("string");
      return Promise.resolve(true);
    });
    const projects = projectsIn(home, { stopSessions });
    await projects.handlers["projects.list"]({}, owner);
    expect(stopSessions).not.toHaveBeenCalled();
    await rm(workspace.path, { recursive: true, force: true });
    await projects.handlers["projects.list"]({}, owner);
    expect(stopSessions.mock.calls).toEqual([[workspace.path]]);
  });

  it("drops every workspace of a project whose worktrees folder was deleted, in one sentence", async () => {
    const { home, repo, gitIn, workspace } = await repoWithWorkspace();
    const more: StoredWorkspace[] = [];
    for (const name of ["w-a", "w-b", "w-c"]) {
      const path = join(home, "worktrees", "repo", name);
      await gitIn(repo, ["worktree", "add", "-q", "-b", name, path]);
      more.push({ id: randomUUID(), name, path: await realpath(path), branch: name });
    }
    await writeFile(
      join(home, "projects.json"),
      JSON.stringify({
        version: 2,
        projects: [{ id: randomUUID(), path: repo, workspaces: [workspace, ...more] }],
      }),
    );
    await rm(join(home, "worktrees", "repo"), { recursive: true, force: true });
    const answer = await projectsIn(home).handlers["projects.list"]({}, owner);
    expect(answer.dropped).toEqual([
      "4 workspaces left repo because they were removed outside Satellite, fix-login, w-a, w-b and w-c. Git still counts some of their branches as checked out until you run git worktree prune.",
    ]);
    expect(answer.projects[0]?.workspaces.map((view) => view.key)).toEqual(["main"]);
    expect(await storedWorkspaceIds(home)).toEqual([]);
  });

  it("replaces a record whose folder a new workspace now holds, so no folder is saved twice", async () => {
    const { home, workspace, projects } = await repoWithWorkspace();
    const listed = await projects.handlers["projects.list"]({}, owner);
    const fresh = { ...workspace, id: randomUUID() };
    await projects.store.addWorkspace(listed.projects[0]?.id ?? "", fresh);
    await projects.flush();
    expect(await storedWorkspaceIds(home)).toEqual([fresh.id]);
    const reread = await projectsIn(home).handlers["projects.list"]({}, owner);
    expect(reread.notice).toBeNull();
  });

  it("drops a workspace when Satellite's whole worktrees folder was deleted", async () => {
    const { home, projects } = await repoWithWorkspace();
    await rm(join(home, "worktrees"), { recursive: true, force: true });
    const answer = await projects.handlers["projects.list"]({}, owner);
    expect(answer.dropped).toEqual([
      "fix-login left repo because its folder was deleted outside Satellite. Git still counts fix-login as checked out there until you run git worktree prune.",
    ]);
    expect(await storedWorkspaceIds(home)).toEqual([]);
  });

  it("explains a dropped workspace whose branch is checked out elsewhere", async () => {
    const { repo, gitIn, workspace, projects } = await repoWithWorkspace();
    await gitIn(repo, ["worktree", "remove", workspace.path]);
    await gitIn(repo, ["switch", "-q", "fix-login"]);
    const answer = await projects.handlers["projects.list"]({}, owner);
    expect(answer.dropped).toEqual([
      "fix-login left repo because its worktree was removed outside Satellite. Its branch fix-login is checked out in repo now.",
    ]);
  });

  it("keeps a workspace that is being archived", async () => {
    const { home, repo, gitIn, workspace, projects } = await repoWithWorkspace();
    await gitIn(repo, ["worktree", "remove", workspace.path]);
    projects.store.busy.add(workspace.id);
    const answer = await projects.handlers["projects.list"]({}, owner);
    expect(answer.dropped).toEqual([]);
    expect(answer.projects[0]?.workspaces[1]).toMatchObject({ key: workspace.id, branch: null });
    expect(await storedWorkspaceIds(home)).toEqual([workspace.id]);
  });

  it("keeps every record when git cannot list worktrees", async () => {
    const { home, repo, gitIn, workspace, projects } = await repoWithWorkspace();
    await gitIn(repo, ["worktree", "remove", workspace.path]);
    git.abandon = true;
    git.exits = true;
    const failed = await projects.handlers["projects.list"]({}, owner);
    expect(failed.dropped).toEqual([]);
    expect(failed.projects[0]?.workspaces.map((view) => [view.key, view.branch])).toEqual([
      ["main", null],
      [workspace.id, null],
    ]);
    git.exits = false;
    timers.real = false;
    timers.instant = false;
    const hung = await projectsIn(home).handlers["projects.list"]({}, owner);
    expect(hung.dropped).toEqual([]);
    expect(hung.projects[0]?.workspaces.map((view) => view.key)).toEqual(["main", workspace.id]);
    expect(await storedWorkspaceIds(home)).toEqual([workspace.id]);
  });

  it("refuses to remove a project that has workspaces", async () => {
    const { home, projects } = await repoWithWorkspace();
    const [project] = (await projects.handlers["projects.list"]({}, owner)).projects;
    await expect(
      projects.handlers["projects.remove"]({ projectId: project?.id ?? "" }, owner),
    ).rejects.toThrow("repo still has 1 workspace. Archive it first, then remove the project.");
    expect(await storedWorkspaceIds(home)).toHaveLength(1);
  });

  it.each([
    ["the worktree's .git file is gone", (repo: string, folder: string) => [join(folder, ".git")]],
    [
      "the repository no longer knows the worktree",
      (repo: string) => [join(repo, ".git", "worktrees", "fix-login")],
    ],
  ])(
    "forgets workspaces git no longer counts when %s, and keeps their folders",
    async (_, gone) => {
      const { home, repo, workspace, projects } = await repoWithWorkspace();
      for (const path of gone(repo, workspace.path)) await rm(path, { recursive: true });
      const [project] = (await projects.handlers["projects.list"]({}, owner)).projects;
      expect(
        await projects.handlers["projects.remove"]({ projectId: project?.id ?? "" }, owner),
      ).toEqual({ forgotWorkspaces: 1 });
      expect(await storedWorkspaceIds(home)).toEqual([]);
      expect(await stat(join(workspace.path, "a")).then((entry) => entry.isFile())).toBe(true);
    },
  );

  it("forgets workspaces of a repository another one replaced, and keeps their folders", async () => {
    const { base, home, repo, gitIn, workspace, projects } = await repoWithWorkspace();
    const [project] = (await projects.handlers["projects.list"]({}, owner)).projects;
    await rename(repo, join(base, "repo-aside"));
    await mkdir(repo);
    await gitIn(repo, ["init", "-q", "-b", "main"]);
    expect(
      await projects.handlers["projects.remove"]({ projectId: project?.id ?? "" }, owner),
    ).toEqual({ forgotWorkspaces: 1 });
    expect(await storedWorkspaceIds(home)).toEqual([]);
    expect(await stat(join(workspace.path, "a")).then((entry) => entry.isFile())).toBe(true);
  });

  it("forgets a missing project and stops it by its id and its own folders", async () => {
    const { home, repo, workspace } = await repoWithWorkspace();
    const stopSessions = vi.fn(() => Promise.resolve(true));
    const stopProject = vi.fn((id: string, folders: readonly string[]) =>
      Promise.resolve(id !== "" && folders.length > 0),
    );
    const projects = projectsIn(home, { stopSessions, stopProject });
    await rm(repo, { recursive: true, force: true });
    const [project] = (await projects.handlers["projects.list"]({}, owner)).projects;
    expect(project?.missing).toBe("folder");
    expect(project?.worktrees).toBe("worktrees/repo");
    expect(
      await projects.handlers["projects.remove"]({ projectId: project?.id ?? "" }, owner),
    ).toEqual({ forgotWorkspaces: 1 });
    expect(await storedWorkspaceIds(home)).toEqual([]);
    expect(stopProject.mock.calls).toEqual([[project?.id, [repo, workspace.path]]]);
    expect(stopSessions).not.toHaveBeenCalled();
  });

  it("keeps a project recorded and starts nothing in it until its sessions have stopped", async () => {
    timers.real = true;
    const home = await homeWith([await mkdtemp(join(tmpdir(), "satellite-project-stop-"))]);
    const stopping = Promise.withResolvers<boolean>();
    const stopProject = vi.fn(() => stopping.promise);
    const { handlers, store } = projectsIn(home, { stopProject });
    const id = (await store.list())[0]?.id ?? "";
    const removal = handlers["projects.remove"]({ projectId: id }, owner);
    await vi.waitFor(() => {
      expect(stopProject).toHaveBeenCalledOnce();
    });
    expect((await store.list()).map((project) => project.id)).toEqual([id]);
    await expect(
      sessionFolder(home, store, { projectId: id, workspace: "main" }),
    ).rejects.toMatchObject({ code: "refused", message: "Satellite is removing that project." });
    await expect(handlers["projects.remove"]({ projectId: id }, owner)).rejects.toThrow(
      "Satellite is already removing",
    );
    stopping.resolve(true);
    expect(await removal).toEqual({ forgotWorkspaces: 0 });
    expect(await store.list()).toEqual([]);
  });

  it("keeps a project whose sessions can't be confirmed stopped, and removes it on a later try", async () => {
    timers.real = true;
    const folder = await mkdtemp(join(tmpdir(), "satellite-project-unconfirmed-"));
    const home = await homeWith([folder]);
    const stopProject = vi.fn(() => Promise.resolve(true)).mockResolvedValueOnce(false);
    const { handlers, store } = projectsIn(home, { stopProject });
    const id = (await store.list())[0]?.id ?? "";
    await expect(handlers["projects.remove"]({ projectId: id }, owner)).rejects.toMatchObject({
      code: "refused",
    });
    expect((await store.list()).map((project) => project.id)).toEqual([id]);
    expect(await sessionFolder(home, store, { projectId: id, workspace: "main" })).toBe(folder);
    await handlers["projects.remove"]({ projectId: id }, owner);
    expect(await store.list()).toEqual([]);
  });

  it("lists a project until the save that removes it is done, so a failed save never hides it", async () => {
    const home = await homeWith([await mkdtemp(join(tmpdir(), "satellite-project-unsaved-"))]);
    const { handlers, store } = projectsIn(home);
    const id = (await store.list())[0]?.id ?? "";
    timers.instant = false;
    hung.writes = true;
    try {
      const removal = handlers["projects.remove"]({ projectId: id }, owner);
      const failed = expect(removal).rejects.toMatchObject({ code: "failed" });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(store.removing.has(id)).toBe(true);
      expect((await store.list()).map((project) => project.id)).toEqual([id]);
      await failed;
    } finally {
      hung.writes = false;
    }
    expect(store.removing.has(id)).toBe(false);
    expect((await store.list()).map((project) => project.id)).toEqual([id]);
  });

  it("counts commits on no remote as ahead when a branch has no upstream", async () => {
    const { gitIn, workspace, projects } = await repoWithWorkspace({ cloned: true });
    await gitIn(workspace.path, ["commit", "-q", "--allow-empty", "-m", "two"]);
    await gitIn(workspace.path, ["commit", "-q", "--allow-empty", "-m", "three"]);
    const answer = await projects.handlers["projects.list"]({}, owner);
    expect(answer.projects[0]?.workspaces.map(({ ahead, behind }) => [ahead, behind])).toEqual([
      [0, 0],
      [2, null],
    ]);
  });

  it("keeps a workspace git leaves out while its folder is still there", async () => {
    const { home, repo, workspace, projects } = await repoWithWorkspace();
    await rm(join(repo, ".git", "worktrees", "fix-login"), { recursive: true, force: true });
    const answer = await projects.handlers["projects.list"]({}, owner);
    expect(answer.dropped).toEqual([]);
    expect(answer.projects[0]?.workspaces[1]).toMatchObject({ key: workspace.id, branch: null });
    expect(await storedWorkspaceIds(home)).toEqual([workspace.id]);
  });

  async function listsWithStoredPath(home: string, from: string, to: string) {
    const stored = join(home, "projects.json");
    const original = await readFile(stored, "utf8");
    await writeFile(stored, original.replace(JSON.stringify(from), JSON.stringify(to)));
    expect(await readFile(stored, "utf8")).toContain(JSON.stringify(to));
    return projectsIn(home).handlers["projects.list"]({}, owner);
  }

  it("keeps a workspace whose stored path reaches git's by a link", async () => {
    const { base, home, workspace } = await repoWithWorkspace();
    await symlink(join(home, "worktrees"), join(base, "linked"), "junction");
    const linked = join(base, "linked", "repo", "fix-login");
    const answer = await listsWithStoredPath(home, workspace.path, linked);
    expect(answer.dropped).toEqual([]);
    expect(await storedWorkspaceIds(home)).toEqual([workspace.id]);
  });

  it("keeps a workspace whose stored path differs from git's by case where the volume ignores case", async (context) => {
    const { home, workspace } = await repoWithWorkspace();
    const upper = workspace.path.replace("fix-login", "FIX-LOGIN");
    const ignoresCase = await stat(upper).then(
      () => true,
      () => false,
    );
    if (!ignoresCase) context.skip();
    const answer = await listsWithStoredPath(home, workspace.path, upper);
    expect(answer.dropped).toEqual([]);
    expect(await storedWorkspaceIds(home)).toEqual([workspace.id]);
  });

  it("adopts a worktree left in its own folder with no record, but never while one is made", async () => {
    const { home, repo, gitIn, projects } = await repoWithWorkspace();
    const leftover = join(home, "worktrees", "repo", "left-over");
    await gitIn(repo, ["worktree", "add", "-q", "-b", "left-over", leftover]);
    const first = await projects.handlers["projects.list"]({}, owner);
    const projectId = first.projects[0]?.id ?? "";
    expect(first.projects[0]?.workspaces.map((workspace) => workspace.name)).toEqual([
      null,
      "fix-login",
      "left-over",
    ]);
    const stored = await storedWorkspaceIds(home);
    expect(stored).toHaveLength(2);
    const again = await projectsIn(home).handlers["projects.list"]({}, owner);
    expect(again.projects[0]?.workspaces.map((workspace) => workspace.key).slice(1)).toEqual(
      stored,
    );
    const making = join(home, "worktrees", "repo", "being-made");
    await gitIn(repo, ["worktree", "add", "-q", "-b", "being-made", making]);
    projects.store.creating.add(projectId);
    const during = await projects.handlers["projects.list"]({}, owner);
    expect(during.projects[0]?.workspaces.map((workspace) => workspace.name)).not.toContain(
      "being-made",
    );
    expect(await storedWorkspaceIds(home)).toEqual(stored);
  });

  it("shows a worktree an agent made outside Satellite, and lets it go quietly", async () => {
    const { repo, gitIn, projects } = await repoWithWorkspace();
    const agent = join(repo, ".claude", "worktrees", "Agent_One");
    await gitIn(repo, ["worktree", "add", "-q", "-b", "agent-one", agent]);
    const first = await projects.handlers["projects.list"]({}, owner);
    const project = first.projects[0];
    expect(
      project?.workspaces.map(({ name, branch, outside, inside }) => ({
        name,
        branch,
        outside,
        inside,
      })),
    ).toEqual([
      { name: null, branch: "main", outside: false, inside: null },
      { name: "fix-login", branch: "fix-login", outside: false, inside: null },
      { name: "agent-one", branch: "agent-one", outside: true, inside: "main" },
    ]);
    await gitIn(repo, ["worktree", "remove", "-f", agent]);
    const after = await projects.handlers["projects.list"]({}, owner);
    expect(after.dropped).toEqual([]);
    expect(after.projects[0]?.workspaces.map((workspace) => workspace.name)).toEqual([
      null,
      "fix-login",
    ]);
  });

  it("shows a worktree an agent made inside a workspace, and drops it once git lets go", async () => {
    const { repo, gitIn, workspace, projects } = await repoWithWorkspace();
    const nested = join(workspace.path, ".claude", "worktrees", "nested");
    await gitIn(repo, ["worktree", "add", "-q", "-b", "nested", nested]);
    const first = await projects.handlers["projects.list"]({}, owner);
    expect(
      first.projects[0]?.workspaces.map(({ name, outside, inside }) => ({ name, outside, inside })),
    ).toEqual([
      { name: null, outside: false, inside: null },
      { name: "fix-login", outside: false, inside: null },
      { name: "nested", outside: true, inside: workspace.id },
    ]);
    await rm(join(repo, ".git", "worktrees", "nested"), { recursive: true, force: true });
    const after = await projects.handlers["projects.list"]({}, owner);
    expect(after.dropped).toEqual([]);
    expect(after.projects[0]?.workspaces.map((each) => each.name)).toEqual([null, "fix-login"]);
  });

  it("never holds back removing a project for a worktree an agent made", async () => {
    const { home, repo, gitIn, projects } = await repoWithWorkspace();
    await gitIn(repo, ["worktree", "remove", "-f", join(home, "worktrees", "repo", "fix-login")]);
    await gitIn(repo, ["worktree", "add", "-q", "-b", "agent-two", join(repo, "agent-two")]);
    const listed = await projects.handlers["projects.list"]({}, owner);
    const project = listed.projects[0];
    expect(project?.workspaces.map((workspace) => workspace.name)).toEqual([null, "agent-two"]);
    const removed = await projects.handlers["projects.remove"](
      { projectId: project?.id ?? "" },
      owner,
    );
    expect(removed.forgotWorkspaces).toBe(0);
    expect((await projects.handlers["projects.list"]({}, owner)).projects).toEqual([]);
  });

  it.skipIf(process.platform === "win32")(
    "never adopts a worktree whose checkout was cut off, and names its folder once",
    async () => {
      const { home, repo, gitIn, projects } = await repoWithWorkspace();
      await writeFile(join(repo, ".gitattributes"), "cut.txt filter=cut\n");
      await writeFile(join(repo, "cut.txt"), "cut\n");
      await gitIn(repo, ["add", ".gitattributes", "cut.txt"]);
      await gitIn(repo, ["commit", "-q", "-m", "two"]);
      await gitIn(repo, ["config", "filter.cut.smudge", "kill -9 0"]);
      const half = join(home, "worktrees", "repo", "half-made");
      const cut = spawn("git", ["-C", repo, "worktree", "add", "-q", "-b", "half-made", half], {
        detached: true,
        stdio: "ignore",
        env: { ...process.env, LC_ALL: "C" },
      });
      const signal = await new Promise<NodeJS.Signals | null>((resolve) => {
        cut.on("exit", (_code, killedBy) => {
          resolve(killedBy);
        });
      });
      expect(signal).toBe("SIGKILL");
      const lock = await readFile(join(repo, ".git", "worktrees", "half-made", "locked"), "utf8");
      expect(lock.trim()).toBe("initializing");
      const first = await projects.handlers["projects.list"]({}, owner);
      expect(first.projects[0]?.workspaces.map((workspace) => workspace.name)).toEqual([
        null,
        "fix-login",
      ]);
      expect(first.dropped).toEqual([
        "Making half-made in repo stopped halfway, so Satellite leaves worktrees/repo/half-made in the Satellite home out of the list. Run git worktree remove --force --force on it to clear it.",
      ]);
      expect(await storedWorkspaceIds(home)).toHaveLength(1);
      expect((await projects.handlers["projects.list"]({}, owner)).dropped).toEqual([]);
      expect(await stat(half).then((entry) => entry.isDirectory())).toBe(true);
    },
  );

  it("shows a dropped workspace again when its record could not be forgotten", async () => {
    const { home, workspace, projects } = await repoWithWorkspace();
    await rm(workspace.path, { recursive: true, force: true });
    hung.failWrites = true;
    try {
      const answer = await projects.handlers["projects.list"]({}, owner);
      expect(answer.dropped).toEqual([]);
      expect(answer.projects[0]?.workspaces[1]).toMatchObject({ key: workspace.id, branch: null });
    } finally {
      hung.failWrites = false;
    }
    expect(await storedWorkspaceIds(home)).toEqual([workspace.id]);
  });

  it("never drops a workspace when git is too old to separate paths safely", async () => {
    const { home, repo, gitIn, workspace, projects } = await repoWithWorkspace();
    await gitIn(repo, ["worktree", "remove", workspace.path]);
    git.olderThanNul = true;
    const answer = await projects.handlers["projects.list"]({}, owner);
    expect(answer.dropped).toEqual([]);
    expect(answer.projects[0]?.workspaces[0]?.branch).toBe("main");
    expect(await storedWorkspaceIds(home)).toEqual([workspace.id]);
  });

  it("reports every project list, and says when projects.json was not read, so a first run is watched and nothing is pruned", async () => {
    timers.real = true;
    for (const release of hung.release.splice(0)) release();
    const readHome = await homeWith([]);
    const setAsideHome = await mkdtemp(join(tmpdir(), "satellite-project-list-"));
    await writeFile(join(setAsideHome, "projects.json"), "{ not json");
    const missingHome = await mkdtemp(join(tmpdir(), "satellite-project-list-"));
    const folder = await realpath(await mkdtemp(join(tmpdir(), "satellite-project-recorded-")));
    await run("git", ["init", "-q", folder], { env: gitEnvironment(join(folder, "none")) });
    const reported = async (home: string) => {
      const recorded = vi.fn<(projects: readonly StoredProject[], wasRead: boolean) => void>();
      const projects = projectsIn(home, { recorded });
      await projects.handlers["projects.list"]({}, owner);
      await projects.add(folder);
      return recorded.mock.calls.map(([list, wasRead]) => [list.map(({ path }) => path), wasRead]);
    };
    expect(await reported(readHome)).toEqual([
      [[], true],
      [[folder], true],
    ]);
    for (const home of [setAsideHome, missingHome]) {
      expect(await reported(home)).toEqual([
        [[], false],
        [[folder], false],
      ]);
    }
  });
});
