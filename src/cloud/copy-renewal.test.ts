import { describe, expect, it } from "vitest";
import { CloudRefusal, createCloudClient, type CloudRequest } from "./cloud-client.ts";
import { minuteMs, unpushedSoFar, unpushedTag } from "./cloud-copy.ts";
import { renewCopy, renewalOf } from "./copy-renewal.ts";

const id = "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11";
const now = 200 * minuteMs;
const run = { startedAt: 0, endsAt: now + 5 * minuteMs };
const session = (status: "working" | "idle") => ({
  id,
  program: "claude" as const,
  agent: "claude" as const,
  workspace: "main",
  title: "",
  state: "running" as const,
  status,
  failure: null,
  reported: true,
  since: 1,
  activeAt: 0,
  createdAt: 0,
  places: [],
});
const quietFor = (minutes: number, status: "working" | "idle" = "idle") => ({
  at: 1_000 * minuteMs,
  activeAt: (1_000 - minutes) * minuteMs,
  sessions: [session(status)],
  step: "ready" as const,
  setup: "none" as const,
});

async function renewed(
  minutes: number,
  { refuses = false, breaks = false, sleeps = false, older = false } = {},
) {
  const requests: CloudRequest[] = [];
  const tags = { satellite: "project", settings: "claude 30m expire listed", unpushed: "-" };
  const sandbox = {
    ...{ name: `satellite-${id}`, status: "running", currentSessionId: "ses_1", createdAt: 1 },
    ...{ vcpus: 2, region: "fra1", timeout: 1, networkPolicy: { mode: "allow-all" }, tags },
  };
  const report = {
    ...{ version: "1", stamp: "a".repeat(64), step: "ready", setup: "none", problem: null },
    ...(older ? {} : { setupCommand: "", variables: [] }),
    ...{ github: null, unpushed: { names: ["fix/login"], more: 0 }, workspaces: [], agents: [] },
    ...quietFor(minutes),
  };
  const client = createCloudClient((request) => {
    requests.push(request);
    const { path } = request;
    if (path.endsWith("/extend-timeout") && refuses) {
      return Promise.reject(new CloudRefusal(400, "extension would exceed maximum"));
    }
    if (path.endsWith("/stop") && sleeps) {
      return Promise.reject(new CloudRefusal(410, "stopped"));
    }
    const answer = path.endsWith("/cmd")
      ? [
          { stream: "stdout", data: JSON.stringify(report) },
          { command: { exitCode: breaks ? 1 : 0 } },
        ]
      : path === "/v2/sandboxes"
        ? [{ sandboxes: [sandbox], pagination: { next: null } }]
        : path.includes("/sessions/")
          ? [{ session: { id: "ses_1", status: "running", createdAt: 0, timeout: run.endsAt } }]
          : [{ sandbox }];
    return Promise.resolve(answer.map((line) => JSON.stringify(line)).join("\n"));
  });
  const [copy] = await client.list();
  if (copy === undefined) throw new Error("no copy");
  const outcome = await renewCopy(client, copy, () => now).catch(() => "failed");
  return { outcome, requests };
}

describe("keeping a copy on", () => {
  it("extends while there was work inside the quiet time, and stops after it", () => {
    expect(renewalOf("30m", run, quietFor(29), now)).toEqual({ kind: "extend", ms: 15 * minuteMs });
    expect(renewalOf("30m", run, quietFor(30), now)).toEqual({ kind: "stop" });
    expect(renewalOf("2h", run, quietFor(30), now).kind).toBe("extend");
    expect(renewalOf("30m", run, quietFor(90, "working"), now).kind).toBe("extend");
    const settingUp = { ...quietFor(90), step: "setup" as const, setup: "running" as const };
    expect(renewalOf("30m", run, settingUp, now).kind).toBe("extend");
  });

  it("gives a copy that just woke its whole quiet time", () => {
    const woken = { startedAt: now - 10 * minuteMs, endsAt: now + 30 * minuteMs };
    expect(renewalOf("30m", woken, quietFor(600), now)).toEqual({ kind: "extend", ms: 0 });
  });

  it("is sure of its note only after it stopped, and never stops over a plan's limit", async () => {
    const quiet = await renewed(45);
    expect(quiet.outcome).toBe("stopped");
    const steps = quiet.requests.flatMap(({ method, path, body }) => {
      if (path.endsWith("/stop")) return [{ stop: true }];
      return method === "PATCH" ? [{ ...body }] : [];
    });
    const noted = (unpushed: string) => ({
      tags: { satellite: "project", settings: "claude 30m expire listed", unpushed },
    });
    expect(steps).toEqual([noted("? fix/login"), { stop: true }, noted("fix/login")]);
    expect((await renewed(45, { older: true })).outcome).toBe("stopped");
    const slept = await renewed(45, { sleeps: true });
    expect(slept.outcome).toBe("stopped");
    expect(slept.requests.findLast(({ method }) => method === "PATCH")?.body).toMatchObject({
      tags: { unpushed: "? fix/login" },
    });
    const on = await renewed(5, { refuses: true });
    expect(on.outcome).toBe("kept");
    expect(on.requests.find(({ method }) => method === "PATCH")?.body).toMatchObject({
      tags: { unpushed: "? fix/login" },
    });
    const broken = await renewed(5, { breaks: true });
    expect(broken.outcome).toBe("failed");
    expect(broken.requests.at(-1)?.body).toMatchObject({ tags: { unpushed: "?" } });
  });

  it("writes the note whole, counts what doesn't fit and marks what it can't know", () => {
    expect(unpushedTag({ names: [], more: 0 })).toBe("");
    expect(unpushedTag({ names: ["a", "b"], more: 3 })).toBe("a b ~3");
    const long = unpushedTag({ names: ["x".repeat(150), "y".repeat(150)], more: 0 });
    expect(long).toBe(`${"x".repeat(150)} ~1`);
    expect(unpushedTag(null)).toBe("?");
    expect(unpushedTag({ names: ["-", "?", "~4"], more: 0 })).toBe("folder- folder? folder~4");
    expect(unpushedSoFar("")).toBe("?");
    expect(unpushedSoFar("x".repeat(200))).toHaveLength(200);
  });
});
