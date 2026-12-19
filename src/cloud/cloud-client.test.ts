import { describe, expect, it } from "vitest";
import { createCloudClient, type CloudRequest } from "./cloud-client.ts";
import { copyName, type CopyChoices } from "./cloud-copy.ts";
import { listedHosts, networkOf, networkPolicy } from "./network.ts";

const id = "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11";
const copy = { kind: "project", id } as const;
const choices: CopyChoices = {
  repository: "acme/shop",
  agent: "claude",
  quiet: "30m",
  keep: false,
  unpushed: "",
};
const machine = {
  size: 4,
  region: "fra1",
  limitMs: 2_700_000,
  network: { kind: "listed", hosts: ["docs.acme.dev"] },
} as const;

function record(changes: object = {}) {
  return {
    name: `satellite-${id}`,
    status: "running",
    currentSessionId: "ses_1",
    createdAt: 1,
    timeout: 2_700_000,
    vcpus: 4,
    region: "fra1",
    networkPolicy: { mode: "custom", allowedDomains: [...listedHosts, "docs.acme.dev"] },
    tags: { satellite: "project", settings: "codex 2h keep", repository: "acme/shop" },
    ...changes,
  };
}

function client(...answers: unknown[]) {
  const requests: CloudRequest[] = [];
  const texts = answers.map((answer) =>
    typeof answer === "string" ? answer : JSON.stringify(answer),
  );
  const cloud = createCloudClient((request) => {
    requests.push(request);
    return Promise.resolve(texts[requests.length - 1] ?? "{}");
  });
  return { cloud, requests };
}

describe("the copies in an account", () => {
  it("lists only sandboxes Satellite made, across pages", async () => {
    const { cloud, requests } = client(
      {
        sandboxes: [
          record(),
          record({ name: "satellite-prod" }),
          record({ name: "someone-elses" }),
          record({ tags: { satellite: "base" } }),
          { name: 7 },
        ],
        pagination: { next: "more" },
      },
      {
        sandboxes: [record({ name: "satellite-deck", tags: { satellite: "deck" } })],
        pagination: { next: null },
      },
    );
    const copies = await cloud.list();
    expect(copies.map(({ kind }) => kind)).toEqual(["project", "deck"]);
    expect(copies[0]).toMatchObject({
      id,
      repository: "acme/shop",
      agent: "codex",
      quiet: "2h",
      keep: true,
      state: "on",
      network: { kind: "listed", hosts: ["docs.acme.dev"] },
    });
    expect(requests[0]?.query).toEqual({ project: "satellite-cloud", limit: "50" });
    expect(requests[1]?.query).toMatchObject({ cursor: "more" });
  });

  it("refuses to touch a sandbox whose name Satellite didn't make", async () => {
    const { cloud, requests } = client({});
    for (const other of ["prod", "../x", id.toUpperCase().slice(1), "base"]) {
      await expect(cloud.remove({ kind: "project", id: other })).rejects.toThrow();
    }
    expect(requests).toEqual([]);
    expect(copyName({ kind: "base", id: "base" })).toBe("satellite-base");
  });

  it("stops a copy that came back with a wider network than asked", async () => {
    const { cloud, requests } = client({ sandbox: record({ networkPolicy: undefined }) }, {});
    await expect(cloud.fork({ kind: "base", id: "base" }, copy, choices, machine)).rejects.toThrow(
      "wider network",
    );
    expect(requests.at(-1)?.path).toBe("/v2/sandboxes/sessions/ses_1/stop");
  });

  it("keeps one saved state for 30 days, or with no end when kept", async () => {
    const { cloud, requests } = client({ sandbox: record() }, { sandbox: record() });
    await cloud.change(copy, choices, machine);
    expect(requests[0]?.body).toMatchObject({ resources: { vcpus: 4, memory: 8192 } });
    await cloud.change(copy, { ...choices, keep: true }, machine);
    const days = 30 * 24 * 3_600_000;
    expect(requests.map(({ body }) => body)).toMatchObject([
      { snapshotExpiration: days, keepLastSnapshots: { count: 1, expiration: days } },
      { snapshotExpiration: 0, keepLastSnapshots: { count: 1, expiration: 0 } },
    ]);
  });
});

describe("when a copy is deleted", () => {
  it("counts from when it fell asleep and never from the end of its run", async () => {
    const days = 30 * 24 * 3_600_000;
    const asleep = { status: "stopped", statusUpdatedAt: 5, snapshotExpiration: days };
    const { cloud } = client({
      sandboxes: [
        record({ expiresAt: 9, snapshotExpiration: days }),
        record(asleep),
        record({ ...asleep, snapshotExpiration: 0 }),
      ],
      pagination: { next: null },
    });
    const copies = await cloud.list();
    expect(copies.map(({ deletedAt }) => deletedAt)).toEqual([null, 5 + days, null]);
  });

  it("reads the saved files' own end, and fails when they are gone", async () => {
    const { cloud } = client(
      { snapshot: { status: "created", expiresAt: 7 } },
      { snapshot: { status: "created" } },
      { snapshot: { status: "deleted" } },
    );
    expect(await cloud.savedUntil("snap_1")).toBe(7);
    expect(await cloud.savedUntil("snap_1")).toBeNull();
    await expect(cloud.savedUntil("snap_1")).rejects.toThrow("gone");
  });
});

describe("a command in a copy", () => {
  it("joins the streamed output and runs by session, which never wakes a copy", async () => {
    const lines = [
      { command: { id: "c", exitCode: null } },
      { stream: "stdout", data: "one" },
      { stream: "stderr", data: "careful" },
      { stream: "stdout", data: "\ntwo" },
      { command: { id: "c", exitCode: 3 } },
    ];
    const { cloud, requests } = client(lines.map((line) => JSON.stringify(line)).join("\n"));
    const result = await cloud.execute("ses_1", { command: "ls", args: ["-a"], timeoutMs: 1000 });
    expect(result).toEqual({ exitCode: 3, stdout: "one\ntwo", stderr: "careful" });
    expect(requests[0]?.path).toBe("/v2/sandboxes/sessions/ses_1/cmd");
  });

  it.each([
    ["nothing", ""],
    ["no end", JSON.stringify({ command: { exitCode: null } })],
    ["a cut stream", JSON.stringify({ stream: "error", data: { code: "x", message: "y" } })],
    ["a page", "<html>"],
  ])("fails on %s instead of guessing", async (_, text) => {
    const { cloud } = client(text);
    await expect(
      cloud.execute("ses_1", { command: "ls", args: [], timeoutMs: 1000 }),
    ).rejects.toThrow();
  });
});

describe("the network of a copy", () => {
  it("sends the listed hosts and reads the same choice back", () => {
    const listed = { kind: "listed", hosts: ["docs.acme.dev"] } as const;
    expect(networkPolicy(listed)).toEqual({ allow: [...listedHosts, "docs.acme.dev"] });
    expect(
      networkOf({ mode: "custom", allowedDomains: [...listedHosts, "docs.acme.dev"] }),
    ).toEqual(listed);
    expect(networkOf({ mode: "allow-all" })).toEqual({ kind: "anywhere" });
  });
});
