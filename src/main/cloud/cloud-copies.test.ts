import { createHash, randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { CloudRefusal, type CloudRequest } from "../../cloud/cloud-client.ts";
import type { SessionOpen } from "../../cloud/kit-calls.ts";
import { stampOf as variablesStampOf } from "../../shared/cloud-choices.ts";
import { deckCopyId, deckId } from "../../shared/deck.ts";
import { createCloudCopies, pauseOf } from "./cloud-copies.ts";

const clock = vi.hoisted((): { minute: () => void } => ({ minute: () => undefined }));
vi.mock("node:timers/promises", async (original) => {
  const { setTimeout: wait } = await original<typeof import("node:timers/promises")>();
  return {
    setTimeout: (ms: number, value: undefined, options: { signal?: AbortSignal }) =>
      ms === 60_000
        ? new Promise<void>((resolve) => {
            clock.minute = resolve;
          })
        : wait(ms === 2000 || ms === 3000 ? 1 : ms, value, options),
  };
});

const mine = { id: "team_mine", plan: "hobby" } as const;
const asked = {
  repository: "acme/shop",
  agent: "claude",
  size: 4,
  quiet: "30m",
  setup: "npm ci",
} as const;
const signInCall = (id: string): SessionOpen => ({
  id,
  program: "github",
  agent: null,
  workspace: "main",
  command: null,
  firstMessage: null,
});
const keptAt = Date.now();
const keptRun = { madeAt: 1, since: keptAt };
const runOf = (copy: { madeAt: number | null; since: number } | undefined) => ({
  madeAt: copy?.madeAt ?? 0,
  since: copy?.since ?? 0,
});
const seen = (unpushed: string, size: 2 | 4 | 8 | null = null, since = keptAt) => ({
  ...{ unpushed, size, madeAt: 1, since },
});
const kit = { version: "a".repeat(64), packed: "cGFja2Vk" };

const stampOf = (held: unknown) => createHash("sha256").update(JSON.stringify(held)).digest("hex");

const unusedMs = 30 * 24 * 3_600_000;
const resized = z.object({ resources: z.object({ vcpus: z.number() }) });

interface Options {
  busy?: boolean;
  prepares?: boolean;
  replacedWhilePreparing?: boolean;
  hangs?: boolean;
  kitVersion?: string;
  state?: string;
  problem?: string;
  forkFails?: boolean | "taken" | "late";
  noteFails?: boolean;
  savedStatus?: string;
  savedUntil?: number;
  losesFiles?: boolean;
  sleepsOnTune?: boolean;
  refusesNetwork?: boolean;
  wakesOpen?: boolean;
  stopFails?: boolean;
  afterStop?: object;
  unreadable?: boolean;
  startedAt?: number;
  network?: object;
  idleMs?: number;
  work?: { names: string[]; more: number };
  sessions?: object[];
}

function cloudWith({
  busy = false,
  prepares = true,
  replacedWhilePreparing = false,
  hangs = false,
  kitVersion = kit.version,
  state = "running",
  problem = "",
  forkFails = false,
  noteFails = false,
  savedStatus = "deleted",
  savedUntil,
  losesFiles = false,
  sleepsOnTune = false,
  refusesNetwork = false,
  wakesOpen = false,
  stopFails = false,
  afterStop = {},
  unreadable = false,
  startedAt = 1,
  network: networkPolicy = { mode: "deny-all" },
  idleMs = 0,
  work,
  sessions = [],
}: Options = {}) {
  const requests: CloudRequest[] = [];
  const called: string[][] = [];
  let held: { path: string; late: Promise<void> } | undefined;
  let base: object[] = [];
  let sandbox: Record<string, unknown> | null = null;
  let savedEnds: number | undefined;
  let prepared = true;
  let made = 0;
  let owner: string = mine.id;
  const paused = new Map<string, Promise<void>>();
  const save = (until?: number) => {
    const given = Number(sandbox?.["snapshotExpiration"] ?? 0);
    savedEnds = until ?? (given === 0 ? undefined : startedAt + given);
  };
  const replace = () => {
    made += 1;
    sandbox = { ...sandbox, createdAt: made };
  };
  const make = (name: string, body: object, team: string = mine.id) => {
    made += 1;
    owner = team;
    const times = { createdAt: made, statusUpdatedAt: startedAt, currentSessionId: "ses_1" };
    sandbox = {
      vcpus: 4,
      region: "fra1",
      ...body,
      name,
      ...{ status: state, ...body },
      ...times,
      networkPolicy,
    };
    save();
  };
  const report = () => ({
    ...{
      version: kitVersion,
      stamp: stampOf([work, sessions.map((one) => ({ ...one, title: "" }))]),
      at: 1 + idleMs,
      activeAt: 1,
    },
    step: work === undefined ? "github" : "ready",
    ...{
      setup: "none",
      setupCommand: "npm ci",
      variables: [{ name: "LOG_LEVEL", value: "debug" }],
      github: null,
      problem,
      unpushed: work ?? null,
      workspaces: [],
      agents: ["claude"],
    },
    sessions,
  });
  const command = (args: readonly string[]) => {
    called.push([...args]);
    if (args.includes("prepare")) {
      if (replacedWhilePreparing) replace();
      prepared = prepares;
      return [{ command: { exitCode: prepares ? 0 : 1 } }];
    }
    if (args.includes("report") && busy) throw new CloudRefusal(429, "Too many requests.");
    if (args.includes("report") && !prepared) return [{ command: { exitCode: 1 } }];
    if (unreadable || !args.includes("report")) return [{ command: { exitCode: 0 } }];
    return [{ stream: "stdout", data: JSON.stringify(report()) }, { command: { exitCode: 0 } }];
  };
  const answer = ({ method, path, body, query }: CloudRequest, team: string): unknown[] => {
    if (path === "/v9/projects/satellite-cloud") return [{ id: "prj_1", name: "satellite-cloud" }];
    if (path === "/v2/sandboxes") {
      const listed = sandbox === null || owner !== team ? [] : [sandbox];
      return [{ sandboxes: [...base, ...listed], pagination: { next: null } }];
    }
    if (path.endsWith("/fork") && body !== undefined && "name" in body) {
      if (forkFails === true) throw new CloudRefusal(500, "Too slow.");
      make(String(body.name), body, team);
      prepared = false;
      if (forkFails !== false) throw new CloudRefusal(forkFails === "taken" ? 409 : 0, "No.");
      return [{ sandbox }];
    }
    if (method === "DELETE") {
      if (forkFails === true && sandbox === null) throw new CloudRefusal(404, "Not found.");
      sandbox = null;
      return [{}];
    }
    if (path.endsWith("/cmd") && body !== undefined && "args" in body && Array.isArray(body.args)) {
      return command(body.args.map(String));
    }
    if (method === "PATCH") {
      if (noteFails) throw new CloudRefusal(500, "Try later.");
      const isTuned = body !== undefined && "networkPolicy" in body && !refusesNetwork;
      const networkPolicy = isTuned ? { mode: "deny-all" } : sandbox?.["networkPolicy"];
      const wanted = resized.safeParse(body).data;
      const sized = wanted === undefined ? {} : { vcpus: wanted.resources.vcpus };
      sandbox = { ...sandbox, ...body, ...sized, networkPolicy };
      if (sleepsOnTune) sandbox = { ...sandbox, status: "stopped" };
      return [{ sandbox }];
    }
    if (path.endsWith("/stop")) {
      if (stopFails) throw new CloudRefusal(500, "Not now.");
      sandbox = { ...sandbox, status: "stopped", ...afterStop };
      save(savedUntil);
      return [{}];
    }
    if (path.endsWith("/network-policy")) {
      const run = { id: sandbox?.["currentSessionId"], status: "running", createdAt: 1 };
      return [{ session: { ...run, timeout: 1, networkPolicy: sandbox?.["networkPolicy"] } }];
    }
    if (path.includes("/snapshots/")) {
      return [
        {
          snapshot: {
            status: sandbox === null || losesFiles ? savedStatus : "created",
            expiresAt: savedEnds,
          },
        },
      ];
    }
    if (path.startsWith("/v2/sandboxes/satellite-")) {
      if (sandbox === null) throw new CloudRefusal(404, "Not found.");
      if (method === "GET" && query?.["resume"] !== "true") return [{ sandbox }];
      const network = wakesOpen ? { networkPolicy: { mode: "allow-all" } } : {};
      sandbox = { ...sandbox, ...network, status: "running", currentSessionId: "ses_2" };
      return [{ sandbox }];
    }
    throw new CloudRefusal(404, "Not found.");
  };
  const copies = createCloudCopies(
    {
      run: () => Promise.resolve(undefined),
      withAccount: (args) => ["--global-config", "/vercel", ...args],
      sender: (team) => async (request) => {
        await paused.get(team ?? "");
        requests.push(request);
        if (request.signal?.aborted === true) throw new Error("aborted");
        const stuck = hangs && JSON.stringify(request.body ?? {}).includes("prepare");
        const waits = new Promise<void>((resolve, reject) => {
          if (!stuck) resolve();
          request.signal?.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
        });
        return waits
          .then(async () => {
            const lines = answer(request, team ?? "");
            if (request.path === held?.path && request.method === "GET") {
              const { late } = held;
              held = undefined;
              await late;
            }
            return lines;
          })
          .then((lines) => lines.map((line) => JSON.stringify(line)).join("\n"));
      },
    },
    () => Promise.resolve(kit),
    () => undefined,
  );
  const shown = () => copies.view().list[0];
  const follow = async (plan: "hobby" | "pro" = "hobby") => {
    copies.follow({ ...mine, plan });
    await vi.waitFor(() => {
      expect(copies.view().read).toBe(true);
    });
  };
  const setWork = (next: typeof work) => {
    work = next;
  };
  const keepFiles = () => {
    losesFiles = false;
  };
  const loseFiles = () => {
    losesFiles = true;
  };
  const hold = (path: string) => {
    let release: () => void = () => undefined;
    const late = new Promise<void>((resolve) => {
      release = resolve;
    });
    held = { path, late };
    return () => {
      release();
    };
  };
  const pause = (team: string) => {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    paused.set(team, promise);
    return () => {
      paused.delete(team);
      resolve(undefined);
    };
  };
  const shareFilesWithBase = (name = "satellite-base", satellite = "base") => {
    base = [{ ...sandbox, name, tags: { satellite } }];
  };
  return {
    setWork,
    keepFiles,
    loseFiles,
    hold,
    pause,
    replace,
    shareFilesWithBase,
    follow,
    copies,
    requests,
    called,
    make,
    shown,
    left: () => sandbox,
  };
}

describe("cloud copies", () => {
  it("says when a quiet copy sleeps, and never later than its plan allows", async () => {
    const minute = 60_000;
    const now = Date.now();
    for (const [plan, onFor, idle, sleepsIn, stopsIn] of [
      ["pro", 40, 27, 3, 1400],
      ["pro", 1438, 5, 2, 2],
      ["hobby", 41, 27, 4, 4],
    ] as const) {
      const startedAt = now - onFor * minute;
      const { copies, follow, make, shown } = cloudWith({
        ...{ startedAt, idleMs: idle * minute, work: { names: [], more: 0 } },
      });
      make(`satellite-${randomUUID()}`, {
        tags: {
          satellite: "project",
          repository: "acme/shop",
          settings: "claude 30m expire listed",
        },
      });
      await follow(plan);
      await vi.waitFor(() => {
        expect(shown()?.step).toBe("ready");
      });
      expect(shown()?.stopsAt).toBe(now + stopsIn * minute);
      const left = (shown()?.sleepsAt ?? 0) - now;
      expect(Math.round(left / minute)).toBe(sleepsIn);
      copies.follow(null);
      await copies.stop();
    }
  });

  it("makes one from the base, behind the listed network, and follows its steps", async () => {
    const { copies, follow, requests, called, shown, make, left } = cloudWith();
    await follow();
    const id = copies.add(asked, "fra1");
    expect(shown()).toMatchObject({ id, state: "making", step: "start" });
    await vi.waitFor(() => {
      expect(shown()).toMatchObject({
        id,
        state: "making",
        step: "github",
        repository: "acme/shop",
      });
    });
    const fork = requests.find(({ path }) => path.endsWith("/satellite-base/fork"));
    expect(fork?.body).toMatchObject({
      name: `satellite-${id}`,
      timeout: 45 * 60_000,
      tags: { settings: "claude 30m expire listed", repository: "acme/shop", unpushed: "?" },
    });
    expect(JSON.stringify(fork?.body)).toContain("registry.npmjs.org");
    const prepare = called.find((args) => args.includes("prepare"));
    expect(JSON.parse(prepare?.at(-1) ?? "")).toEqual({
      copy: id,
      repository: "acme/shop",
      setup: "npm ci",
    });
    const signIn = await copies.open(id, signInCall(id));
    expect(signIn.slice(0, 13)).toEqual([
      ...["--global-config", "/vercel", "sandbox", "exec", "--interactive", "--no-extend-timeout"],
      ...["--project", "prj_1", "--scope", "team_mine", `satellite-${id}`, "--", "node"],
    ]);
    expect(JSON.parse(signIn.at(-1) ?? "")).toMatchObject({ id, program: "github" });
    make(`satellite-${id}`, { tags: left()?.["tags"], status: "stopped" });
    await expect(copies.open(id, signInCall(id))).rejects.toThrow("went to sleep");
    await copies.stop();
  });

  it("leaves nothing behind when a copy can't start or Satellite quits meanwhile", async () => {
    const broken = cloudWith({ prepares: false });
    await broken.follow();
    broken.copies.add(asked, "fra1");
    await vi.waitFor(() => {
      expect(broken.shown()).toMatchObject({ state: "failed", step: "start" });
    });
    expect(broken.left()).toBeNull();

    const quit = cloudWith({ hangs: true });
    await quit.follow();
    quit.copies.add(asked, "fra1");
    await vi.waitFor(() => {
      expect(quit.left()).not.toBeNull();
    });
    await quit.copies.stop();
    expect(quit.left()).toBeNull();
  });

  it("reads a sleeping copy from its tags alone, so nothing wakes it", async () => {
    const { copies, requests, make, shown } = cloudWith({ state: "stopped" });
    const id = "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11";
    const tags = {
      satellite: "project",
      settings: "codex 15m keep listed",
      repository: "acme/shop",
    };
    make(`satellite-${id}`, { tags });
    copies.follow(mine);
    await vi.waitFor(() => {
      expect(shown()).toMatchObject({ id, state: "asleep", agent: "codex", step: null });
    });
    expect(requests.every(({ path, query }) => !path.includes("/cmd") && !query?.["resume"])).toBe(
      true,
    );
    await copies.stop();
  });

  it("puts its own script back once into a copy that runs another", async () => {
    const { copies, called, make, shown } = cloudWith({ kitVersion: "c".repeat(64) });
    make("satellite-0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11", {
      tags: { satellite: "project", settings: "claude 30m expire listed", repository: "acme/shop" },
    });
    copies.follow(mine);
    await vi.waitFor(() => {
      expect(shown()).toMatchObject({ step: "github" });
    });
    expect(called.filter((args) => args.includes(kit.packed))).toHaveLength(1);
    await copies.stop();
  });

  it("waits out a 429 before it puts its script back or prepares anything", async () => {
    const { copies, called, make, shown } = cloudWith({ busy: true });
    make("satellite-0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11", {
      tags: { satellite: "project", settings: "claude 30m expire listed", repository: "acme/shop" },
    });
    copies.follow(mine);
    await vi.waitFor(() => {
      expect(shown()?.problem).toBeTruthy();
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(called.filter((args) => args.includes("report"))).toHaveLength(1);
    expect(called.filter((args) => args.includes(kit.packed) || args.includes("prepare"))).toEqual(
      [],
    );
    await copies.stop();
  });

  it("refuses what the plan can't run, and a second copy while one is made", async () => {
    const { copies, follow } = cloudWith();
    expect(() => copies.add(asked, "fra1")).toThrow("Connect Vercel");
    copies.follow(mine);
    expect(() => copies.add(asked, "fra1")).toThrow("still reading");
    await follow();
    expect(() => copies.add({ ...asked, size: 8 }, "fra1")).toThrow("Pro plan");
    expect(() => copies.add({ ...asked, quiet: "2h" }, "fra1")).toThrow("Pro plan");
    copies.add(asked, "fra1");
    expect(() => copies.add(asked, "fra1")).toThrow("another copy");
    await copies.stop();
  });

  it("shows only what the window accepts, and never makes a second copy of a repository", async () => {
    const { copies, follow, shown } = cloudWith({ problem: "" });
    await follow();
    copies.add(asked, "fra1");
    await vi.waitFor(() => {
      expect(shown()).toMatchObject({ step: "github", problem: null });
    });
    expect(() => copies.add(asked, "fra1")).toThrow("already has a cloud copy");
    await copies.stop();
  });

  it("removes a sandbox that turns up after its copy was given up", async () => {
    const { copies, follow, make, left, shown } = cloudWith({ forkFails: true });
    await follow();
    const id = copies.add(asked, "fra1");
    await vi.waitFor(
      () => {
        expect(shown()).toMatchObject({ state: "failed" });
      },
      { timeout: 8000 },
    );
    expect(shown()?.problem).toContain("may be left in satellite-cloud");
    make(`satellite-${id}`, {
      tags: { satellite: "project", settings: "claude 30m expire listed", repository: "acme/shop" },
    });
    copies.follow(null);
    copies.follow(mine);
    await vi.waitFor(() => {
      expect(left()).toBeNull();
    });
    await copies.stop();
  }, 15_000);

  const id = "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11";
  const kept = async (options: Options, unpushed = "-") => {
    const cloud = cloudWith({ startedAt: keptAt, work: { names: [], more: 0 }, ...options });
    const tags = { satellite: "project", settings: "claude 30m expire listed", unpushed };
    cloud.make(`satellite-${id}`, {
      tags: { ...tags, repository: "acme/shop" },
      currentSnapshotId: "snap_1",
      snapshotExpiration: unusedMs,
    });
    await cloud.follow();
    const reads = (wanted: object) =>
      vi.waitFor(() => {
        expect(cloud.shown()).toMatchObject(wanted);
      });
    return { ...cloud, reads };
  };

  it("trusts a note only from a stop, so a copy that wakes can't claim it is all pushed", async () => {
    const { copies, shown, left, reads, setWork } = await kept({});
    await reads({ state: "on", step: "ready", unpushed: "" });
    setWork({ names: ["fix/login"], more: 0 });
    await copies.act(id, "stop", seen(""));
    expect(shown()).toMatchObject({ state: "asleep", unpushed: "fix/login" });
    await expect(copies.act(id, "stop", seen(""))).rejects.toThrow("changed meanwhile");
    await copies.act(id, "wake", seen(""));
    expect(left()).toMatchObject({ status: "running", tags: { unpushed: "? fix/login" } });
    await reads({ state: "on", unpushed: "fix/login" });
    await copies.stop();

    const again = await kept({ work: { names: ["fix/login"], more: 0 } });
    await again.reads({ step: "ready" });
    await again.copies.act(id, "restart", seen(""));
    expect(again.left()).toMatchObject({ status: "running", tags: { unpushed: "? fix/login" } });
    const order = again.requests.map(({ path }) => path);
    expect(order.lastIndexOf(`/v2/sandboxes/satellite-${id}`)).toBeGreaterThan(
      order.findIndex((path) => path.endsWith("/stop")),
    );
    await expect(again.copies.act(id, "wake", seen(""))).rejects.toThrow("changed meanwhile");
    await again.copies.stop();

    for (const [state, after] of [
      ["running", "running"],
      ["stopped", "stopped"],
    ] as const) {
      const sized = await kept({ state, work: { names: ["fix/login"], more: 0 } });
      if (state === "running") await sized.reads({ step: "ready" });
      await expect(sized.copies.act(id, "resize", seen("", 8))).rejects.toThrow("Pro plan");
      await sized.copies.act(id, "resize", seen("", 2));
      expect(sized.left()).toMatchObject({
        status: after,
        resources: { vcpus: 2, memory: 4096 },
      });
      expect(sized.requests.some(({ path }) => path.endsWith("/stop"))).toBe(state === "running");
      await sized.copies.stop();
    }
    const opened = await kept({ state: "stopped", network: { mode: "allow-all" } });
    await opened.copies.act(id, "resize", seen("", 2));
    expect(opened.left()).toMatchObject({ tags: { settings: "claude 30m expire listed" } });
    await expect(opened.copies.act(id, "wake", seen(""))).rejects.toThrow("wider network");
    expect(opened.left()).toMatchObject({ status: "stopped" });
    await opened.copies.stop();

    for (const [afterStop, said] of [
      [{ currentSessionId: "ses_2" }, "changed meanwhile"],
      [{ status: "failed" }, "saving it failed"],
    ] as const) {
      const other = await kept({ afterStop });
      await expect(other.copies.act(id, "restart", seen(""))).rejects.toThrow(said);
      expect(other.left()?.["status"]).not.toBe("running");
      await other.copies.stop();
    }

    const held = await kept({ stopFails: true });
    await expect(held.copies.act(id, "restart", seen(""))).rejects.toThrow("Not now");
    expect(held.left()).toMatchObject({ status: "running" });
    await held.copies.stop();

    const unread = await kept({ unreadable: true });
    await unread.copies.act(id, "stop", seen("?"));
    expect(unread.left()).toMatchObject({ status: "stopped", tags: { unpushed: "?" } });
    await unread.copies.stop();

    const unstopped = await kept({ stopFails: true });
    await expect(unstopped.copies.act(id, "stop", seen(""))).rejects.toThrow("Not now");
    expect(unstopped.left()).toMatchObject({ status: "running", tags: { unpushed: "?" } });
    await unstopped.copies.stop();

    const unnoted = await kept({ noteFails: true });
    await expect(unnoted.copies.act(id, "stop", seen(""))).rejects.toThrow("Try later");
    expect(unnoted.left()).toMatchObject({ status: "running" });
    await unnoted.copies.stop();
  });

  it("opens and closes an agent in a copy that is on, and leaves a sleeping one alone", async () => {
    const { copies, called, reads, left, make } = await kept({});
    await reads({ step: "ready" });
    const call = { ...signInCall(id), program: "claude", agent: "claude" } as const;
    expect((await copies.open(id, signInCall(id))).at(-1)).toContain("github");
    const opened = await copies.open(id, call);
    expect(JSON.parse(opened.at(-1) ?? "")).toEqual(call);
    await copies.close(id, id);
    expect(called.filter((args) => args.includes("close"))).toHaveLength(1);
    make(`satellite-${id}`, { tags: left()?.["tags"], status: "stopped" });
    await expect(copies.open(id, call)).rejects.toThrow("went to sleep");
    await expect(copies.close(id, id)).rejects.toThrow("may still run");
    expect(called.filter((args) => args.includes("close"))).toHaveLength(1);
    await copies.stop();
  });

  it("says which sessions wait for you, until one is dismissed, and names the question a key answers", async () => {
    const asking = {
      ...{ id, program: "claude", agent: "claude", workspace: "main", title: "", since: 7 },
      ...{ state: "running", status: "needs-you", failure: null, reported: true },
      ...{ activeAt: 1, createdAt: 1, places: [] },
    };
    const shell = { ...asking, id: randomUUID(), program: "shell", agent: null };
    const { copies, called, follow, make, setWork, shown } = cloudWith({
      work: { names: [], more: 0 },
      sessions: [asking, shell],
    });
    make(`satellite-${id}`, {
      tags: { satellite: "project", repository: "acme/shop", settings: "claude 30m expire listed" },
    });
    await follow("hobby");
    await vi.waitFor(() => {
      expect(shown()?.step).toBe("ready");
    });
    const workspace = { projectId: id, workspace: "main" };
    expect(copies.needing()).toEqual([{ session: id, since: 7, workspace, reason: "claude" }]);
    await copies.heard(id, id, "AnswerKey");
    const key = called.find((args) => args.includes("key"));
    expect(JSON.parse(key?.at(-1) ?? "")).toEqual({ id, name: "AnswerKey", since: 7 });
    expect(copies.dismiss(randomUUID())).toBe(false);
    expect(copies.dismiss(id)).toBe(true);
    expect(copies.needing()).toEqual([]);
    asking.since = 9;
    setWork({ names: ["fix/login"], more: 0 });
    await vi.waitFor(() => {
      expect(copies.needing()).toHaveLength(1);
    }, 5000);
    await copies.stop();
  });

  it("shows a session's new name, which leaves the report's stamp as it was, and no spinner frame", async () => {
    const working = {
      ...{ id, program: "claude", agent: "claude", workspace: "main", title: "Fixing", since: 7 },
      ...{ state: "running", status: "working", failure: null, reported: true },
      ...{ activeAt: 1, createdAt: 1, places: [] },
    };
    const { copies, follow, make, shown } = cloudWith({
      work: { names: [], more: 0 },
      sessions: [working],
    });
    make(`satellite-${id}`, {
      tags: { satellite: "project", repository: "acme/shop", settings: "claude 30m expire listed" },
    });
    await follow("hobby");
    await vi.waitFor(() => {
      expect(shown()?.sessions.map(({ title }) => title)).toEqual(["Fixing"]);
    });
    working.title = "Testing";
    await vi.waitFor(() => {
      expect(shown()?.sessions.map(({ title }) => title)).toEqual(["Testing"]);
    }, 5000);
    working.title = "\u2802 Testing";
    await new Promise((resolve) => setTimeout(resolve, 2500));
    expect(shown()?.sessions.map(({ title }) => title)).toEqual(["Testing"]);
    await copies.stop();
  });

  it("removes only what the question named, and says gone only once the files are", async () => {
    const { copies, shown, left, reads, setWork } = await kept({});
    await reads({ step: "ready", unpushed: "" });
    setWork({ names: ["fix/login"], more: 0 });
    await expect(copies.act(id, "remove", seen(""))).rejects.toThrow("changed meanwhile");
    expect(shown()).toMatchObject({ state: "on", unpushed: "fix/login" });
    await copies.act(id, "remove", seen("fix/login"));
    expect(left()).toBeNull();
    expect(shown()).toBeUndefined();
    await copies.stop();

    const unsure = await kept({ savedStatus: "failed", state: "stopped" });
    await expect(unsure.copies.act(id, "remove", seen(""))).rejects.toThrow("hasn't confirmed");
    expect(unsure.shown()).toBeUndefined();
    await unsure.copies.stop();

    const neverSlept = await kept({ savedStatus: "created", state: "stopped" });
    neverSlept.shareFilesWithBase();
    await neverSlept.copies.act(id, "remove", seen(""));
    expect(neverSlept.left()).toBeNull();
    await neverSlept.copies.stop();
  });

  const deckTags = { satellite: "deck", settings: "claude 30m keep listed", unpushed: "-" };

  it("makes the Deck's one copy with Keep on and no repository, under an id of its own", async () => {
    const asking = {
      ...{ id, program: "claude", agent: "claude", workspace: "main", title: "", since: 7 },
      ...{ state: "running", status: "needs-you", failure: null, reported: true },
      ...{ activeAt: 1, createdAt: 1, places: [] },
    };
    const elsewhere = { ...asking, id: randomUUID(), workspace: id };
    const { copies, follow, requests, called, shown, left } = cloudWith({
      ...{ work: { names: ["x"], more: 0 }, sessions: [asking, elsewhere] },
    });
    await follow();
    expect(copies.addDeck("fra1")).toBe(deckCopyId);
    expect(() => copies.addDeck("fra1")).toThrow("already has a cloud copy");
    await vi.waitFor(() => {
      expect(shown()).toMatchObject({ id: deckCopyId, step: "ready", keep: true });
    });
    expect(shown()).toMatchObject({ repository: null, unpushed: "" });
    expect(() => copies.addDeck("fra1")).toThrow("already has a cloud copy");
    const fork = requests.find(({ path }) => path.endsWith("/fork"));
    expect(fork?.body).toMatchObject({ name: "satellite-deck", snapshotExpiration: 0 });
    expect(fork?.body).toHaveProperty("tags", deckTags);
    expect(JSON.stringify(fork?.body)).toContain("registry.npmjs.org");
    const prepare = called.find((args) => args.includes("prepare"));
    expect(JSON.parse(prepare?.at(-1) ?? "")).toEqual({
      copy: "deck",
      repository: null,
      setup: "",
    });
    expect([copies.inside(deckCopyId), copies.inside(id)]).toEqual([deckId, id]);
    const workspace = { projectId: deckCopyId, workspace: "main" };
    expect(copies.needing()).toEqual([{ session: id, since: 7, workspace, reason: "claude" }]);
    expect(copies.subject(workspace)).toMatchObject({ project: "Deck", deck: true, cloud: true });
    await copies.close(deckCopyId, id);
    const opened = await copies.open(deckCopyId, { ...signInCall(id), program: "shell" });
    expect(opened).toContain("satellite-deck");
    await copies.act(deckCopyId, "remove", seen("", null, 1));
    expect(left()).toBeNull();
    expect(shown()).toBeUndefined();
    await copies.stop();
  });

  it("removes the Deck's copy unread, and lists no repository a tag gives it", async () => {
    const { copies, follow, make, shown, left } = cloudWith({ state: "stopped" });
    make("satellite-deck", { tags: { ...deckTags, unpushed: "?", repository: "acme/shop" } });
    await follow();
    expect(shown()).toMatchObject({ id: deckCopyId, repository: null, unpushed: "" });
    await expect(copies.act(deckCopyId, "retry", seen(""))).rejects.toThrow("changed meanwhile");
    await copies.act(deckCopyId, "remove", seen("", null, 1));
    expect(left()).toBeNull();
    await copies.stop();
  });

  it("refuses an act on a run other than the one its row showed", async () => {
    const { copies, requests, shown } = await kept({});
    const before = requests.length;
    const moved = copies.act(id, "stop", seen("", null, keptAt - 1));
    await expect(moved).rejects.toThrow("changed meanwhile");
    expect(requests.slice(before).filter(({ method }) => method !== "GET")).toEqual([]);
    expect(shown()).toMatchObject({ state: "on" });
    await copies.stop();
  });

  it("removes only the Deck copy the question named, never one that took its place", async () => {
    const { copies, follow, make, requests, replace, left } = cloudWith({ state: "stopped" });
    make("satellite-deck", { tags: deckTags });
    await follow();
    const removal = { unpushed: "", size: null, since: 1 };
    const other = copies.act(deckCopyId, "remove", { ...removal, madeAt: 2 });
    await expect(other).rejects.toThrow("changed meanwhile");
    replace();
    const named = copies.act(deckCopyId, "remove", { ...removal, madeAt: 1 });
    await expect(named).rejects.toThrow("changed meanwhile");
    expect(requests.some(({ method }) => method === "DELETE")).toBe(false);
    expect(left()).toMatchObject({ createdAt: 2 });
    await copies.act(deckCopyId, "remove", { ...removal, madeAt: 2 });
    expect(left()).toBeNull();
    await copies.stop();
  });

  it("cleans up only the Deck copy its own attempt made, and only while it is still owed", async () => {
    const network = { mode: "allow-all" };
    const removed = cloudWith({ network });
    await removed.follow();
    removed.copies.addDeck("fra1");
    await vi.waitFor(() => {
      expect(removed.shown()?.problem).toContain("Satellite removed it");
    });
    await removed.copies.settled();
    expect(removed.requests.filter(({ method }) => method === "DELETE")).toHaveLength(1);
    await removed.copies.stop();

    const { copies, follow, requests, shown, left } = cloudWith({
      prepares: false,
      replacedWhilePreparing: true,
    });
    await follow();
    copies.addDeck("fra1");
    await vi.waitFor(() => {
      expect(shown()).toMatchObject({ id: deckCopyId, madeAt: 2 });
    });
    expect(requests.some(({ method }) => method === "DELETE")).toBe(false);
    expect(left()).not.toBeNull();
    await copies.stop();
  });

  it("keeps a Deck copy made on the next team when the last team's attempt ends", async () => {
    const { copies, follow, requests, pause } = cloudWith({ hangs: true });
    const preparing = () =>
      requests.filter(({ body }) => JSON.stringify(body ?? {}).includes("prepare")).length;
    await follow();
    copies.addDeck("fra1");
    await vi.waitFor(() => {
      expect(preparing()).toBe(1);
    });
    const release = pause(mine.id);
    copies.follow({ id: "team_other", plan: "hobby" });
    await vi.waitFor(() => {
      expect(copies.view().read).toBe(true);
    });
    copies.addDeck("fra1");
    await vi.waitFor(() => {
      expect(preparing()).toBe(2);
    });
    release();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(copies.view().list).toMatchObject([{ id: deckCopyId, state: "making", problem: null }]);
    expect(requests.some(({ method }) => method === "DELETE")).toBe(false);
    await copies.stop();
  });

  it("never removes a Deck copy it can't be sure it made, and shows it instead", async () => {
    const { copies, follow, make, requests, shown, left } = cloudWith({ state: "stopped" });
    await follow();
    make("satellite-deck", { tags: deckTags });
    copies.addDeck("fra1");
    const isShown = () =>
      vi.waitFor(() => {
        expect(shown()).toMatchObject({ id: deckCopyId, state: "asleep" });
      });
    await isShown();
    expect(requests.some(({ path }) => path.endsWith("/fork"))).toBe(false);
    expect(left()).not.toBeNull();
    await copies.stop();

    for (const forkFails of ["taken", "late"] as const) {
      const raced = cloudWith({ forkFails });
      await raced.follow();
      raced.copies.addDeck("fra1");
      await vi.waitFor(() => {
        expect(raced.shown()).toMatchObject({ id: deckCopyId, state: "making", step: "github" });
      });
      expect(raced.requests.some(({ method }) => method === "DELETE")).toBe(false);
      expect(raced.called.filter((args) => args.includes("prepare"))).toHaveLength(1);
      await raced.copies.stop();
    }
  });

  it("prepares no Deck copy whose network is wider than asked", async () => {
    const network = { mode: "allow-all" };
    const { copies, follow, shown, called } = cloudWith({ forkFails: "late", network });
    await follow();
    copies.addDeck("fra1");
    await vi.waitFor(() => {
      expect(shown()?.problem).toContain("report couldn't be read");
    });
    expect(called.some((args) => args.includes("prepare"))).toBe(false);
    await copies.stop();
  });

  it("takes no project's sandbox under an id of the Deck's, and still opens the Deck's copy", async () => {
    for (const taken of [deckId, deckCopyId, deckId.toUpperCase()]) {
      const { copies, follow, make, shown, shareFilesWithBase } = cloudWith({
        work: { names: [], more: 0 },
      });
      make(`satellite-${taken}`, {
        tags: { ...deckTags, satellite: "project", repository: "acme/shop" },
      });
      await follow();
      expect(copies.view().list).toEqual([]);
      expect(copies.isCopy(taken)).toBe(false);
      shareFilesWithBase(`satellite-${taken}`, "project");
      make("satellite-deck", { tags: deckTags });
      copies.follow(null);
      await follow();
      await vi.waitFor(() => {
        expect(shown()).toMatchObject({ id: deckCopyId, step: "ready" });
      });
      expect(copies.view().list).toHaveLength(1);
      const opened = await copies.open(deckCopyId, { ...signInCall(id), program: "shell" });
      expect(opened).toContain("satellite-deck");
      await copies.close(deckCopyId, id);
      await copies.stop();
    }
  });

  it("removes the Deck's copy it made itself when that one can't be used", async () => {
    for (const options of [{ prepares: false }, { network: { mode: "allow-all" } }]) {
      const { copies, follow, shown, left } = cloudWith(options);
      await follow();
      copies.addDeck("fra1");
      await vi.waitFor(
        () => {
          expect(shown()).toMatchObject({ state: "failed", step: "start" });
        },
        { timeout: 8000 },
      );
      expect(left()).toBeNull();
      await copies.stop();
    }
  }, 20_000);

  const listed = { kind: "listed", hosts: [] } as const;
  const keepOn = { quiet: "15m", keep: true, network: listed, seenNetwork: listed } as const;

  it("wakes a sleeping copy to keep its files, then says so only once Vercel confirms it", async () => {
    const asleep = { state: "stopped", work: { names: ["fix/login"], more: 0 } };
    const { copies, shown, left, requests } = await kept({ ...asleep, savedStatus: "created" });
    requests.length = 0;
    const tuned = copies.tune(id, keepOn, keptRun);
    expect(shown()).toMatchObject({ state: "waking" });
    await tuned;
    const steps = requests
      .filter(({ path }) => path !== "/v2/sandboxes" && !path.startsWith("/v9/"))
      .map(({ method, path, body }) => {
        const sent = JSON.stringify(body ?? {});
        if (method !== "PATCH") return path.replace(/^.*\//, "");
        return sent.includes("snapshotExpiration") ? "tune" : "note";
      });
    expect(steps.filter((step) => step !== "cmd")).toEqual([
      ...["snap_1", "snap_1", "note", `satellite-${id}`, "tune", "network-policy"],
      ...["note", "stop", "note", "snap_1", "snap_1"],
    ]);
    expect(shown()).toMatchObject({ state: "asleep", keep: true, quiet: "15m", deletedAt: null });
    expect(left()).toMatchObject({ snapshotExpiration: 0, tags: { unpushed: "fix/login" } });
    await copies.tune(id, { ...keepOn, keep: false }, keptRun);
    expect(shown()?.keep).toBe(false);
    expect(shown()?.deletedAt).toBeGreaterThan(Date.now());
    await copies.stop();

    for (const [keep, savedUntil] of [
      [true, Date.now() + unusedMs],
      [false, 9],
    ] as const) {
      const unsure = await kept({ ...asleep, savedUntil });
      const tags = { tags: unsure.left()?.["tags"], currentSnapshotId: "snap_1" };
      unsure.make(`satellite-${id}`, { ...tags, snapshotExpiration: keep ? unusedMs : 0 });
      unsure.copies.follow(null);
      await unsure.follow();
      const tuned = unsure.copies.tune(id, { keep }, runOf(unsure.shown()));
      await expect(tuned).rejects.toThrow("set your earlier choice again");
      const before = keep ? "expire" : "keep";
      expect(unsure.left()).toMatchObject({
        snapshotExpiration: keep ? unusedMs : 0,
        tags: { settings: `claude 30m ${before} listed` },
      });
      expect(unsure.shown()).toMatchObject({ keep: false, deletedAt: savedUntil });
      await unsure.copies.stop();
    }
  });

  it("wakes no copy whose files Vercel says are gone, and leaves a past date to Vercel", async () => {
    const lost = await kept({ savedStatus: "deleted", losesFiles: true });
    await lost.copies.act(id, "stop", seen(""));
    lost.requests.length = 0;
    await expect(lost.copies.act(id, "wake", seen(""))).rejects.toThrow("files are gone");
    const resumes = ({ query }: CloudRequest) => query?.["resume"] !== undefined;
    expect(lost.requests.some(resumes)).toBe(false);
    expect(lost.requests.filter(({ path }) => path.endsWith("/snap_1"))).toHaveLength(2);
    expect(lost.shown()?.deletedAt).toBe(0);
    await lost.copies.stop();

    const late = await kept({ savedUntil: 9 });
    await late.copies.act(id, "stop", seen(""));
    expect(late.shown()?.deletedAt).toBe(9);
    late.requests.length = 0;
    await late.copies.act(id, "wake", seen(""));
    expect(late.requests.some(resumes)).toBe(true);
    await late.copies.stop();
  });

  it("asks Vercel again once a sleeping copy's date passed, so gone files read as gone", async () => {
    const { copies, loseFiles, shown } = await kept({ savedUntil: 9 });
    await copies.act(id, "stop", seen(""));
    expect(shown()?.deletedAt).toBe(9);
    loseFiles();
    clock.minute();
    await vi.waitFor(() => {
      expect(shown()?.deletedAt).toBe(0);
    });
    await copies.stop();
  });

  it("removes a copy shown as deleted only while Vercel still says its files are gone", async () => {
    const work = { names: ["fix/login"], more: 0 };
    const back = await kept({ state: "stopped", work, losesFiles: true }, "fix/login");
    expect(back.shown()?.deletedAt).toBe(0);
    back.keepFiles();
    await expect(back.copies.act(id, "remove", seen("fix/login"))).rejects.toThrow(
      "changed meanwhile",
    );
    expect(back.left()).not.toBeNull();
    await back.copies.stop();

    const gone = await kept({ state: "stopped", work, losesFiles: true }, "fix/login");
    await gone.copies.act(id, "remove", seen("fix/login"));
    expect(gone.left()).toBeNull();
    await gone.copies.stop();
  });

  it("shows how long a sleeping copy is kept from its files, and confirms one that fell asleep", async () => {
    const wrong = await kept({ state: "stopped" });
    const tags = { ...z.record(z.string(), z.string()).parse(wrong.left()?.["tags"]) };
    const body = { currentSnapshotId: "snap_1", snapshotExpiration: unusedMs };
    wrong.make(`satellite-${id}`, {
      ...body,
      tags: { ...tags, settings: "claude 30m keep listed" },
    });
    wrong.copies.follow(null);
    await wrong.follow();
    expect(wrong.shown()?.keep).toBe(false);
    expect(wrong.shown()?.deletedAt).toBeGreaterThan(Date.now());
    await wrong.copies.tune(id, { keep: true }, runOf(wrong.shown()));
    expect(wrong.shown()).toMatchObject({ state: "asleep", keep: true, deletedAt: null });
    await wrong.copies.stop();

    const dozed = await kept({ sleepsOnTune: true });
    await dozed.reads({ step: "ready" });
    const tuned = dozed.copies.tune(id, { keep: true }, runOf(dozed.shown()));
    await expect(tuned).rejects.toThrow("set your earlier choice again");
    expect(dozed.left()).toMatchObject({ snapshotExpiration: unusedMs });
    await dozed.copies.stop();

    const stuck = await kept({ state: "stopped", stopFails: true });
    await expect(stuck.copies.tune(id, { keep: true }, runOf(stuck.shown()))).rejects.toThrow(
      "It answered Not now. That copy is awake now. Stop it when you don't need it.",
    );
    expect(stuck.shown()).toMatchObject({ state: "on" });
    await stuck.copies.stop();
  });

  it("changes quiet time and network without waking a copy, and refuses one that moved", async () => {
    const run = { madeAt: 1, since: keptAt };
    const quiet = { ...keepOn, keep: false };
    const { copies, left, requests } = await kept({ state: "stopped" });
    await copies.tune(id, quiet, keptRun);
    expect(left()).toMatchObject({
      status: "stopped",
      tags: { settings: "claude 15m expire listed" },
    });
    expect(requests.some(({ query }) => query?.["resume"] !== undefined)).toBe(false);
    await expect(copies.tune(id, { ...quiet, quiet: "2h" }, keptRun)).rejects.toThrow("Pro plan");
    await expect(copies.setUp(id, "npm ci", "", run)).rejects.toThrow("Wake it first");
    await copies.stop();

    const moved = await kept({});
    await moved.reads({ step: "ready", setup: { command: "npm ci", state: "none" } });
    const held = await variablesStampOf([{ name: "LOG_LEVEL", value: "debug" }]);
    const ci = [{ name: "CI", value: "1" }];
    await expect(
      moved.copies.keepVariables(id, ci, await variablesStampOf([]), run),
    ).rejects.toThrow("changed meanwhile");
    await expect(moved.copies.setUp(id, "make", "", run)).rejects.toThrow("changed meanwhile");
    const before = { madeAt: 1, since: keptAt - 1 };
    await expect(moved.copies.keepVariables(id, ci, held, before)).rejects.toThrow(
      "changed meanwhile",
    );
    await expect(moved.copies.setUp(id, "make", "npm ci", before)).rejects.toThrow(
      "changed meanwhile",
    );
    await expect(moved.copies.tune(id, quiet, before)).rejects.toThrow("changed meanwhile");
    expect(moved.called.some((args) => args.includes("variables") || args.includes("setup"))).toBe(
      false,
    );
    expect(await moved.copies.keepVariables(id, ci, held, run)).toEqual({});
    const sent = moved.called.find((args) => args.includes("variables"))?.at(-1);
    expect(JSON.parse(sent ?? "")).toEqual({ variables: [{ name: "CI", value: "1" }] });
    moved.make(`satellite-${id}`, { tags: moved.left()?.["tags"], status: "stopped" });
    moved.requests.length = 0;
    await expect(moved.copies.tune(id, quiet, keptRun)).rejects.toThrow("changed meanwhile");
    expect(moved.requests.some(({ method }) => method === "PATCH")).toBe(false);
    await moved.copies.stop();

    const wide = await kept({ network: { mode: "allow-all" }, refusesNetwork: true });
    wide.requests.length = 0;
    await expect(wide.copies.tune(id, quiet, keptRun)).rejects.toThrow("changed meanwhile");
    expect(wide.requests.some(({ method }) => method === "PATCH")).toBe(false);
    const anywhere = { kind: "anywhere" } as const;
    await expect(
      wide.copies.tune(id, { ...quiet, seenNetwork: anywhere }, keptRun),
    ).rejects.toThrow("wider network");
    expect(wide.left()).toMatchObject({ status: "stopped" });
    await wide.copies.stop();
  });

  it("keeps an action and its result when a list from before it arrives late", async () => {
    const { copies, shown, hold, requests } = await kept({ state: "stopped" });
    const answerLate = hold("/v2/sandboxes");
    clock.minute();
    await vi.waitFor(() => {
      expect(requests.filter(({ path }) => path === "/v2/sandboxes")).toHaveLength(2);
    });
    const removed = copies.act(id, "remove", seen(""));
    expect(shown()).toMatchObject({ state: "removing" });
    await expect(copies.act(id, "wake", seen(""))).rejects.toThrow("still working");
    await removed;
    answerLate();
    await new Promise((done) => setTimeout(done, 20));
    expect(shown()).toBeUndefined();
    await copies.stop();
  });

  it("finishes a wake after a sign-out, so a wider network is still stopped", async () => {
    const { copies, left, hold } = await kept({ state: "stopped", wakesOpen: true });
    const answerLate = hold(`/v2/sandboxes/satellite-${id}`);
    const woken = copies.act(id, "wake", seen(""));
    await vi.waitFor(() => {
      expect(left()).toMatchObject({ status: "running" });
    });
    copies.follow(null);
    answerLate();
    await expect(woken).rejects.toThrow();
    expect(left()).toMatchObject({ status: "stopped" });
    await copies.stop();

    const again = await kept({ wakesOpen: true });
    await again.reads({ step: "ready" });
    const wakeLate = again.hold(`/v2/sandboxes/satellite-${id}`);
    const restarted = again.copies.act(id, "restart", seen(""));
    await vi.waitFor(() => {
      const { path, method } = again.requests.at(-1) ?? {};
      expect([method, path]).toEqual(["GET", `/v2/sandboxes/satellite-${id}`]);
    });
    again.copies.follow(null);
    wakeLate();
    await expect(restarted).rejects.toThrow();
    expect(again.left()).toMatchObject({ status: "stopped" });
    await again.copies.stop();
  });
});

describe("pauseOf", () => {
  it("doubles the wait after each 429 up to five minutes, and keeps Vercel's own when longer", () => {
    const busy = new CloudRefusal(429, "Too many requests.");
    expect([1, 2, 3, 4, 5].map((limits) => pauseOf(busy, limits, 10_000))).toEqual([
      20_000, 40_000, 80_000, 160_000, 300_000,
    ]);
    expect(pauseOf(new CloudRefusal(429, "Slow down.", 120_000), 1, 10_000)).toBe(120_000);
    expect(pauseOf(new CloudRefusal(429, "Slow down.", 3_600_000), 1, 10_000)).toBe(300_000);
    expect(pauseOf(new CloudRefusal(500, "Down."), 3, 10_000)).toBe(10_000);
  });
});
