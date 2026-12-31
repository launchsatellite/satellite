import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { CloudRefusal, type CloudRequest } from "../../cloud/cloud-client.ts";
import { createCloudSetup } from "./cloud-setup.ts";

interface Sandbox {
  status: string;
  tags: unknown;
  [key: string]: unknown;
}

const apiConfig = join("functions", "api.func", ".vc-config.json");

async function webFolder(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "satellite-web-"));
  await mkdir(join(folder, "static"));
  await writeFile(join(folder, "static", "page.html"), "hello");
  const schedules = { renew: { schedule: "*/15 * * * *", function: "renew" } };
  await writeFile(join(folder, "config.json"), JSON.stringify({ version: 3, schedules }));
  await mkdir(join(folder, "functions", "api.func"), { recursive: true });
  await writeFile(join(folder, apiConfig), JSON.stringify({ handler: "api.mjs" }));
  return folder;
}

async function vercelWith({
  protects = true,
  installs = true,
  loses = false,
  isGuarded = () => Promise.resolve(true),
  stuck = false,
  fails = false,
  opened = {},
  shared = false,
}: {
  protects?: boolean;
  installs?: boolean;
  loses?: boolean;
  isGuarded?: (host: string) => Promise<boolean>;
  stuck?: boolean;
  fails?: boolean;
  opened?: Record<string, unknown>;
  shared?: boolean;
} = {}) {
  const folder = await webFolder();
  let deploys = 0;
  const deployed: { uid: string; version: string; config: string; api: string }[] = [];
  const requests: CloudRequest[] = [];
  const held = { scripts: Promise.resolve() };
  let project: { id: string; name: string; ssoProtection: { deploymentType: string } } | null =
    null;
  let sandbox: Sandbox | null = null;
  let grok = false;
  const answer = async ({ method, path, body, signal }: CloudRequest): Promise<unknown> => {
    signal?.throwIfAborted();
    const sent: Record<string, unknown> = { ...body };
    if (path.startsWith("/v9/projects/") || path === "/v11/projects") {
      if (method === "GET" && project === null) throw new CloudRefusal(404, "Project not found.");
      project ??= {
        id: "prj_1",
        name: "satellite-cloud",
        ssoProtection: { deploymentType: "preview" },
      };
      if (method !== "GET" && protects) project.ssoProtection = { deploymentType: "all" };
      const production =
        deployed.length === 0
          ? null
          : { id: deployed.at(-1)?.uid, alias: ["cloud-mine.vercel.app", "other-mine.vercel.app"] };
      return {
        ...project,
        targets: { production },
        ...opened,
      };
    }
    if (project === null) throw new CloudRefusal(404, "Project not found.");
    if (path === "/v4/aliases") {
      const protectionBypass = shared ? { key: { scope: "shareable-link" } } : null;
      return { aliases: [{ protectionBypass }] };
    }
    if (path === "/v6/deployments") {
      const found = deployed.map(({ uid, version }) => ({ uid, meta: { satellite: version } }));
      return { deployments: found.reverse() };
    }
    if (path.startsWith("/v13/deployments/")) {
      if (stuck) throw new CloudRefusal(500, "Internal error");
      deployed.splice(
        deployed.findIndex(({ uid }) => path.endsWith(uid)),
        1,
      );
      return {};
    }
    if (path === "/v2/sandboxes") {
      return { sandboxes: sandbox === null ? [] : [sandbox], pagination: { next: null } };
    }
    if (path === "/v3/sandboxes") {
      sandbox = {
        ...{ name: sent["name"], region: sent["region"], currentSessionId: "ses_1", createdAt: 1 },
        ...{ status: "running", tags: sent["tags"] },
      };
      if (loses) {
        loses = false;
        throw new Error("the answer was lost");
      }
      return { sandbox };
    }
    if (sandbox === null) throw new CloudRefusal(404, "Sandbox not found.");
    if (path.endsWith("/stop")) sandbox.status = "stopped";
    if (path === "/v2/sandboxes/satellite-base") {
      sandbox.status = "running";
      if (method === "PATCH") Object.assign(sandbox, { tags: sent["tags"] });
      return { sandbox };
    }
    if (path.endsWith("/cmd")) {
      await held.scripts;
      signal?.throwIfAborted();
      if (JSON.stringify(sent).includes("--version")) {
        const data = `claude 2.1.353 (Claude Code)\ncodex codex-cli 0.179.0\ngrok ${grok ? "grok 2.0.25 (d45)" : ""}\n`;
        return [{ stream: "stdout", data }, { command: { exitCode: 0 } }];
      }
      grok ||= installs;
      return [{ command: { exitCode: installs ? 0 : 1 } }];
    }
    return { session: { id: "ses_1", status: "running", createdAt: 1, timeout: 1 } };
  };
  const base = createCloudSetup(
    {
      run: async (args) => {
        const output = join(args[args.indexOf("--cwd") + 1] ?? "", ".vercel", "output");
        const version = args.at(-1)?.replace("satellite=", "") ?? "";
        deployed.push({
          uid: `dpl_${String(deploys++)}`,
          version,
          config: await readFile(join(output, "config.json"), "utf8"),
          api: await readFile(join(output, apiConfig), "utf8"),
        });
        if (fails && deployed.length > 1) throw new Error("no answer");
        return { exitCode: 0, stdout: "", stderr: "" };
      },
      withAccount: (args) => [...args],
      sender: () => async (request) => {
        requests.push(request);
        if (request.signal?.aborted === true) throw new Error("aborted");
        const found = await answer(request);
        return (Array.isArray(found) ? found : [found])
          .map((one) => JSON.stringify(one))
          .join("\n");
      },
    },
    { folder, isGuarded },
    () => undefined,
  );
  const settled = () =>
    vi.waitFor(() => {
      const view = base.view();
      if (view.working !== null || view.base.state === "reading" || view.web.state === "reading")
        throw new Error("still working");
      return view;
    }, settling);
  return { base, deployed, held, requests, settled, status: () => sandbox?.status };
}

const settling = { timeout: 8000 };
const mine = { id: "team_mine", plan: "hobby" } as const;

describe("setting up the cloud", () => {
  it("is made behind the Vercel login, reads what it holds and sleeps again", async () => {
    const { base, requests, settled, status } = await vercelWith();
    base.follow(mine);
    expect((await settled()).base).toEqual({ state: "none" });
    base.setUp("fra1");
    expect(await settled()).toEqual({
      base: {
        state: "ready",
        region: "fra1",
        agents: { claude: "2.1.353", codex: "0.179.0", grok: null },
      },
      web: { state: "none" },
      working: null,
      problem: null,
    });
    const made = requests.map(({ path }) => path);
    expect(made.indexOf("/v11/projects")).toBeLessThan(made.indexOf("/v3/sandboxes"));
    expect(status()).toBe("stopped");
  });

  it("makes nothing in a project Vercel doesn't protect", async () => {
    const { base, requests, settled } = await vercelWith({ protects: false });
    base.follow(mine);
    await settled();
    base.setUp("fra1");
    expect((await settled()).problem?.text).toContain("behind your Vercel login");
    expect(requests.some(({ path }) => path === "/v3/sandboxes")).toBe(false);
  });

  it("installs an agent, one job at a time, and says when it failed", async () => {
    const { base, settled, status } = await vercelWith();
    base.follow(mine);
    await settled();
    base.setUp("fra1");
    expect(() => {
      base.install("grok");
    }).toThrow("still setting something up");
    await settled();
    base.install("grok");
    expect((await settled()).base).toMatchObject({ agents: { grok: "2.0.25" } });
    expect(status()).toBe("stopped");

    const broken = await vercelWith({ installs: false });
    broken.base.follow(mine);
    await broken.settled();
    broken.base.setUp("fra1");
    await broken.settled();
    broken.base.install("grok");
    expect((await broken.settled()).problem?.text).toBe("Grok Build didn't install. Try again.");
    expect(broken.status()).toBe("stopped");
  });

  it("holds the base open for its terminal, then reads it again and lets it sleep", async () => {
    const { base, settled, status } = await vercelWith();
    base.follow(mine);
    await settled();
    await expect(base.open()).rejects.toThrow("didn't open");
    expect((await settled()).problem?.text).toContain("Set it up again");
    base.setUp("fra1");
    await settled();
    const { args, close } = await base.open();
    expect(args.slice(-5)).toEqual(["satellite-base", "--", "bash", "-c", "bash -l; exit 0"]);
    expect(base.view().working).toBe("terminal");
    expect(status()).toBe("running");
    await expect(base.open()).rejects.toThrow("still setting something up");
    close();
    expect(await settled()).toMatchObject({ base: { state: "ready" }, problem: null });
    expect(status()).toBe("stopped");
    await base.open();
    base.follow(null);
    await base.settled();
    expect(status()).toBe("stopped");
  });

  it("stops a base whose answer was lost, and reads it when set up again", async () => {
    const { base, requests, settled, status } = await vercelWith({ loses: true });
    base.follow(mine);
    await settled();
    base.setUp("fra1");
    expect((await settled()).problem?.text).toContain("Try again");
    expect(status()).toBe("stopped");
    base.setUp("fra1");
    const again = await settled();
    expect(again).toMatchObject({ problem: null, base: { agents: { claude: "2.1.353" } } });
    expect(requests.filter(({ path }) => path === "/v3/sandboxes")).toHaveLength(1);
    expect(status()).toBe("stopped");
  });

  it("keeps a job but starts none while the team can't be read", async () => {
    const { base, settled } = await vercelWith();
    base.follow(mine);
    await settled();
    base.setUp("fra1");
    base.follow(undefined);
    expect((await settled()).base).toMatchObject({ state: "ready" });
    expect(() => {
      base.install("grok");
    }).toThrow("who is on that team");
  });

  it("drops its work and shows nothing of the old team once the account is gone", async () => {
    const { base, held, settled, status } = await vercelWith();
    base.follow(mine);
    await settled();
    const script = Promise.withResolvers<undefined>();
    held.scripts = script.promise;
    base.setUp("fra1");
    await vi.waitFor(() => {
      expect(status()).toBe("running");
    });
    base.follow(null);
    script.resolve(undefined);
    await base.settled();
    expect(await settled()).toEqual({
      base: { state: "closed" },
      web: { state: "closed" },
      working: null,
      problem: null,
    });
    expect(status()).toBe("stopped");
    expect(() => {
      base.setUp("fra1");
    }).toThrow("Connect Vercel");
  });

  it("deploys the web app on the plan's schedule and knows when it is current", async () => {
    const { base, deployed, settled } = await vercelWith();
    base.follow(mine);
    await settled();
    base.deploy();
    expect((await settled()).web).toEqual({
      state: "ready",
      address: "https://cloud-mine.vercel.app/",
      current: true,
      guarded: true,
    });
    expect(deployed[0]?.config).toContain("*/15 * * * *");
    base.follow({ ...mine, plan: "pro" });
    await vi.waitFor(() => {
      expect(base.view().web).toMatchObject({ current: false });
    });
    base.deploy();
    expect((await settled()).web).toMatchObject({ current: true });
    expect(deployed.map(({ config }) => config)).toEqual([expect.stringContaining("*/5 * * * *")]);
    expect(deployed.map(({ api }) => z.unknown().parse(JSON.parse(api)))).toEqual([
      { handler: "api.mjs", environment: { SATELLITE_PLAN: "pro" } },
    ]);
  });

  it("removes a web app unless every address proves guarded", async () => {
    const other = (host: string) => host.startsWith("other");
    const reached = (host: string) =>
      other(host) ? Promise.reject(new Error("offline")) : Promise.resolve(true);
    const opened = (host: string) =>
      other(host) ? Promise.reject(new Error("offline")) : Promise.resolve(false);
    for (const [isGuarded, said] of [
      [opened, "could be opened"],
      [reached, "couldn't check"],
    ] as const) {
      const { base, deployed, settled } = await vercelWith({ isGuarded });
      base.follow(mine);
      await settled();
      base.deploy();
      expect((await settled()).problem?.text).toContain(said);
      expect(deployed).toEqual([]);
    }
    const left = await vercelWith({ isGuarded: () => Promise.resolve(false), stuck: true });
    left.base.follow(mine);
    await left.settled();
    left.base.deploy();
    expect((await left.settled()).problem?.text).toContain("couldn't remove it");
    await vi.waitFor(() => {
      expect(left.base.view().web).toMatchObject({ guarded: false });
    });
  });

  it("takes down only what a failed upload left, and an unchecked one after sign-out", async () => {
    const lost = await vercelWith({ fails: true });
    lost.base.follow(mine);
    await lost.settled();
    lost.base.deploy();
    await lost.settled();
    lost.base.deploy();
    expect((await lost.settled()).problem).toMatchObject({ job: "web" });
    expect(lost.deployed.map(({ uid }) => uid)).toEqual(["dpl_0"]);

    const answers: ((guarded: boolean) => void)[] = [];
    const left = await vercelWith({
      isGuarded: () => new Promise((resolve) => answers.push(resolve)),
    });
    left.base.follow(mine);
    await left.settled();
    left.base.deploy();
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    }, settling);
    left.base.follow(null);
    for (const answer of answers) answer(false);
    await left.base.settled();
    expect(left.deployed).toEqual([]);
  });

  it("deploys none beside another way in", async () => {
    for (const way of [
      { opened: { protectionBypass: { key: {} } } },
      { opened: { passwordProtection: { deploymentType: "all" } } },
      { shared: true },
    ]) {
      const { base, deployed, settled } = await vercelWith(way);
      base.follow(mine);
      await settled();
      base.deploy();
      expect((await settled()).problem?.text).toContain("without your Vercel login");
      expect(deployed).toEqual([]);
    }
  });
});
