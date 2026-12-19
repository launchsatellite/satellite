import { describe, expect, it, vi } from "vitest";
import { CloudRefusal, type CloudRequest } from "../../cloud/cloud-client.ts";
import { createCloudCopies } from "./cloud-copies.ts";

const mine = { id: "team_mine", plan: "hobby" } as const;
const asked = {
  repository: "acme/shop",
  agent: "claude",
  size: 4,
  quiet: "30m",
  setup: "npm ci",
} as const;
const kit = { version: "a".repeat(64), packed: "cGFja2Vk" };

function cloudWith({
  prepares = true,
  hangs = false,
  kitVersion = kit.version,
  state = "running",
} = {}) {
  const requests: CloudRequest[] = [];
  const called: string[][] = [];
  let sandbox: Record<string, unknown> | null = null;
  const make = (name: string, body: object) => {
    const times = { createdAt: 1, statusUpdatedAt: 1, currentSessionId: "ses_1" };
    const networkPolicy = { mode: "deny-all" };
    sandbox = { vcpus: 4, region: "fra1", ...body, name, status: state, ...times, networkPolicy };
  };
  const report = () => ({
    ...{ version: kitVersion, stamp: "b".repeat(64), at: 1, activeAt: 1, step: "github" },
    ...{ setup: "none", github: null, problem: null, unpushed: null, workspaces: [] },
    sessions: [],
  });
  const command = (args: readonly string[]) => {
    called.push([...args]);
    if (args.includes("prepare")) return [{ command: { exitCode: prepares ? 0 : 1 } }];
    if (!args.includes("report")) return [{ command: { exitCode: 0 } }];
    return [{ stream: "stdout", data: JSON.stringify(report()) }, { command: { exitCode: 0 } }];
  };
  const answer = ({ method, path, body }: CloudRequest): unknown[] => {
    if (path === "/v9/projects/satellite-cloud") return [{ id: "prj_1", name: "satellite-cloud" }];
    if (path === "/v2/sandboxes") {
      return [{ sandboxes: sandbox === null ? [] : [sandbox], pagination: { next: null } }];
    }
    if (path.endsWith("/fork") && body !== undefined && "name" in body) {
      make(String(body.name), body);
      return [{ sandbox }];
    }
    if (method === "DELETE") {
      sandbox = null;
      return [{}];
    }
    if (path.endsWith("/cmd") && body !== undefined && "args" in body && Array.isArray(body.args)) {
      return command(body.args.map(String));
    }
    throw new CloudRefusal(404, "Not found.");
  };
  const copies = createCloudCopies(
    {
      run: () => Promise.resolve(undefined),
      withAccount: (args) => ["--global-config", "/vercel", ...args],
      sender: () => (request) => {
        requests.push(request);
        if (request.signal?.aborted === true) return Promise.reject(new Error("aborted"));
        const held = hangs && JSON.stringify(request.body ?? {}).includes("prepare");
        const waits = new Promise<void>((resolve, reject) => {
          if (!held) resolve();
          request.signal?.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
        });
        return waits
          .then(() => answer(request))
          .then((lines) => lines.map((line) => JSON.stringify(line)).join("\n"));
      },
    },
    () => Promise.resolve(kit),
    () => undefined,
  );
  const shown = () => copies.view().list[0];
  return { copies, requests, called, make, shown, left: () => sandbox };
}

describe("cloud copies", () => {
  it("makes one from the base, behind the listed network, and follows its steps", async () => {
    const { copies, requests, called, shown } = cloudWith();
    copies.follow(mine);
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
    const signIn = await copies.githubSignIn(id);
    expect(signIn.slice(0, 13)).toEqual([
      ...["--global-config", "/vercel", "sandbox", "exec", "--interactive", "--no-extend-timeout"],
      ...["--project", "prj_1", "--scope", "team_mine", `satellite-${id}`, "--", "node"],
    ]);
    expect(JSON.parse(signIn.at(-1) ?? "")).toMatchObject({ program: "github", command: null });
    await copies.stop();
  });

  it("leaves nothing behind when a copy can't start or Satellite quits meanwhile", async () => {
    const broken = cloudWith({ prepares: false });
    broken.copies.follow(mine);
    broken.copies.add(asked, "fra1");
    await vi.waitFor(() => {
      expect(broken.shown()).toMatchObject({ state: "failed", step: "start" });
    });
    expect(broken.left()).toBeNull();

    const quit = cloudWith({ hangs: true });
    quit.copies.follow(mine);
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

  it("refuses what the plan can't run, and a second copy while one is made", async () => {
    const { copies } = cloudWith();
    expect(() => copies.add(asked, "fra1")).toThrow("Connect Vercel");
    copies.follow(mine);
    expect(() => copies.add({ ...asked, size: 8 }, "fra1")).toThrow("Pro plan");
    expect(() => copies.add({ ...asked, quiet: "2h" }, "fra1")).toThrow("Pro plan");
    copies.add(asked, "fra1");
    expect(() => copies.add(asked, "fra1")).toThrow("another copy");
    await copies.stop();
  });
});
