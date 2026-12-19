import { describe, expect, it, vi } from "vitest";
import { CloudRefusal, type CloudRequest } from "../../cloud/cloud-client.ts";
import { createCloudBase } from "./cloud-base.ts";

interface Sandbox {
  status: string;
  tags: unknown;
  [key: string]: unknown;
}

function vercelWith({ protects = true, installs = true, loses = false } = {}) {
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
      return project;
    }
    if (project === null) throw new CloudRefusal(404, "Project not found.");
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
  const base = createCloudBase(
    {
      run: () => Promise.resolve(undefined),
      sender: () => async (request) => {
        requests.push(request);
        const found = await answer(request);
        return (Array.isArray(found) ? found : [found])
          .map((one) => JSON.stringify(one))
          .join("\n");
      },
    },
    () => undefined,
  );
  const settled = () =>
    vi.waitFor(() => {
      const view = base.view();
      if (view.working !== null || view.base.state === "reading") throw new Error("still working");
      return view;
    });
  return { base, held, requests, settled, status: () => sandbox?.status };
}

describe("the base sandbox", () => {
  it("is made behind the Vercel login, reads what it holds and sleeps again", async () => {
    const { base, requests, settled, status } = vercelWith();
    base.follow("team_mine");
    expect((await settled()).base).toEqual({ state: "none" });
    base.setUp("fra1");
    expect(await settled()).toEqual({
      base: {
        state: "ready",
        region: "fra1",
        agents: { claude: "2.1.353", codex: "0.179.0", grok: null },
      },
      working: null,
      problem: null,
    });
    const made = requests.map(({ path }) => path);
    expect(made.indexOf("/v11/projects")).toBeLessThan(made.indexOf("/v3/sandboxes"));
    expect(status()).toBe("stopped");
  });

  it("makes nothing in a project Vercel doesn't protect", async () => {
    const { base, requests, settled } = vercelWith({ protects: false });
    base.follow("team_mine");
    await settled();
    base.setUp("fra1");
    expect((await settled()).problem).toContain("behind your Vercel login");
    expect(requests.some(({ path }) => path === "/v3/sandboxes")).toBe(false);
  });

  it("installs an agent, one job at a time, and says when it failed", async () => {
    const { base, settled, status } = vercelWith();
    base.follow("team_mine");
    await settled();
    base.setUp("fra1");
    expect(() => {
      base.install("grok");
    }).toThrow("busy");
    await settled();
    base.install("grok");
    expect((await settled()).base).toMatchObject({ agents: { grok: "2.0.25" } });
    expect(status()).toBe("stopped");

    const broken = vercelWith({ installs: false });
    broken.base.follow("team_mine");
    await broken.settled();
    broken.base.setUp("fra1");
    await broken.settled();
    broken.base.install("grok");
    expect((await broken.settled()).problem).toBe("Grok Build didn't install. Try again.");
    expect(broken.status()).toBe("stopped");
  });

  it("stops a base whose answer was lost, and reads it when set up again", async () => {
    const { base, requests, settled, status } = vercelWith({ loses: true });
    base.follow("team_mine");
    await settled();
    base.setUp("fra1");
    expect((await settled()).problem).toContain("Try again");
    expect(status()).toBe("stopped");
    base.setUp("fra1");
    const again = await settled();
    expect(again).toMatchObject({ problem: null, base: { agents: { claude: "2.1.353" } } });
    expect(requests.filter(({ path }) => path === "/v3/sandboxes")).toHaveLength(1);
    expect(status()).toBe("stopped");
  });

  it("keeps a job but starts none while the team can't be read", async () => {
    const { base, settled } = vercelWith();
    base.follow("team_mine");
    await settled();
    base.setUp("fra1");
    base.follow(undefined);
    expect((await settled()).base).toMatchObject({ state: "ready" });
    expect(() => {
      base.install("grok");
    }).toThrow("who is on that team");
  });

  it("drops its work and shows nothing of the old team once the account is gone", async () => {
    const { base, held, settled, status } = vercelWith();
    base.follow("team_mine");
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
    expect(await settled()).toEqual({ base: { state: "closed" }, working: null, problem: null });
    expect(status()).toBe("stopped");
    expect(() => {
      base.setUp("fra1");
    }).toThrow("Connect Vercel");
  });
});
