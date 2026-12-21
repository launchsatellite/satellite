import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  CloudRefusal,
  CloudTrouble,
  CopyReplaced,
  createCloudClient,
  type CloudRequest,
  type CloudSend,
} from "./cloud-client.ts";
import { copyName, type CloudCopy, type CopyChoices } from "./cloud-copy.ts";
import { listedHosts } from "../shared/cloud-choices.ts";
import { callKit } from "./kit-upload.ts";
import { networkOf, networkPolicy } from "./network.ts";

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
  const send: CloudSend = (request) => {
    requests.push(request);
    const answer = answers[requests.length - 1];
    if (answer instanceof Error) return Promise.reject(answer);
    return Promise.resolve(texts[requests.length - 1] ?? "{}");
  };
  return { cloud: createCloudClient(send), send, requests };
}

const on = { sandbox: record() };
const tuned: CloudCopy = {
  ...{ ...choices, ...copy, installed: { claude: "2.1.0" }, state: "on", session: "ses_1" },
  ...{ size: 4, region: "fra1", network: machine.network, confined: true, changedAt: 1 },
  ...{ madeAt: 1, limitMs: 1, deletedAt: null, saved: null },
};
const tuning = { quiet: "30m", keep: false, network: machine.network } as const;
const copies = {
  sandboxes: [record({ currentSnapshotId: "snap_1" })],
  pagination: { next: null },
};
const asleep = { sandbox: record({ status: "stopped" }) };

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
      await expect(cloud.remove({ kind: "project", id: other }, null)).rejects.toThrow();
    }
    expect(requests).toEqual([]);
    expect(copyName({ kind: "base", id: "base" })).toBe("satellite-base");
  });

  it("acts only on runs and saved files it read itself", async () => {
    const { cloud, requests } = client(asleep);
    for (const other of ["ses_1", "..", "ses_1/../../x"]) {
      await expect(cloud.stop(other)).rejects.toThrow("isn't a run");
      await expect(cloud.terminalPass(other)).rejects.toThrow("isn't a run");
      await expect(cloud.savedUntil(other)).rejects.toThrow("aren't files");
    }
    expect(requests).toEqual([]);
  });

  it("keeps showing a copy whose answer has a part it can't read", async () => {
    const { cloud } = client({
      sandboxes: [
        record({ status: "resuming", region: "us-east-1", vcpus: "many" }),
        record({ status: "constructor" }),
      ],
      pagination: { next: null },
    });
    expect(await cloud.list()).toMatchObject([
      { id, state: "on" },
      { id, state: "on" },
    ]);
  });

  it("names the project on every request that changes a copy", async () => {
    const { cloud, requests } = client(on, on, asleep, on, "");
    await cloud.create(copy, choices, machine);
    await cloud.fork({ kind: "base", id: "base" }, copy, choices, machine);
    await cloud.tune(tuned, tuning);
    await cloud.wake({ ...copy, network: machine.network });
    await cloud.remove(copy, null);
    expect(requests[0]?.body).toMatchObject({ projectId: "satellite-cloud" });
    for (const { query } of requests.slice(1)) {
      expect(query).toMatchObject({ projectId: "satellite-cloud" });
    }
    expect(requests.map(({ query }) => query?.["resume"])).toEqual([
      undefined,
      undefined,
      undefined,
      "true",
      undefined,
    ]);
  });

  it("keeps one saved state for 30 days, or with no end when kept", async () => {
    const { cloud, requests } = client(asleep, asleep);
    await cloud.tune(tuned, tuning);
    await cloud.tune(tuned, { ...tuning, quiet: "15m", keep: true });
    const days = 30 * 24 * 3_600_000;
    expect(requests.map(({ body }) => body)).toMatchObject([
      { snapshotExpiration: days, keepLastSnapshots: { count: 1, expiration: days } },
      { snapshotExpiration: 0, keepLastSnapshots: { count: 1, expiration: 0 } },
    ]);
    const { tags, ...rest } = z.looseObject({ tags: z.unknown() }).parse(requests[1]?.body);
    expect(tags).toEqual({
      ...{ satellite: "project", settings: "claude 15m keep listed", repository: "acme/shop" },
      ...{ unpushed: "-", agents: "claude=2.1.0" },
    });
    for (const left of ["timeout", "resources", "region"]) expect(rest).not.toHaveProperty(left);
  });
});

describe("when a copy is deleted", () => {
  it("counts from when it fell asleep and never from the end of its run", async () => {
    const days = 30 * 24 * 3_600_000;
    const stopped = { status: "stopped", statusUpdatedAt: 5, snapshotExpiration: days };
    const { cloud } = client({
      sandboxes: [
        record({ expiresAt: 9, snapshotExpiration: days }),
        record(stopped),
        record({ ...stopped, snapshotExpiration: 0 }),
      ],
      pagination: { next: null },
    });
    const copies = await cloud.list();
    expect(copies.map(({ deletedAt }) => deletedAt)).toEqual([null, 5 + days, null]);
  });

  it("reads the saved files' own end, and fails when they are gone", async () => {
    const { cloud } = client(
      copies,
      { snapshot: { status: "created", expiresAt: 7 } },
      { snapshot: { status: "created" } },
      { snapshot: { status: "deleted" } },
      ...[0, -1, 1.5].map((expiresAt) => ({ snapshot: { status: "created", expiresAt } })),
    );
    await cloud.list();
    expect(await cloud.savedUntil("snap_1")).toBe(7);
    expect(await cloud.savedUntil("snap_1")).toBeNull();
    await expect(cloud.savedUntil("snap_1")).rejects.toThrow("gone");
    for (let tries = 0; tries < 3; tries += 1)
      await expect(cloud.savedUntil("snap_1")).rejects.toThrow();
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
    const output = lines.map((line) => JSON.stringify(line)).join("\n");
    const { cloud, requests } = client(copies, output);
    await cloud.list();
    const result = await cloud.execute("ses_1", { command: "ls", args: ["-a"], timeoutMs: 1000 });
    expect(result).toEqual({ exitCode: 3, stdout: "one\ntwo", stderr: "careful" });
    expect(requests[1]?.path).toBe("/v2/sandboxes/sessions/ses_1/cmd");
  });

  it.each([
    ["nothing", ""],
    ["no end", JSON.stringify({ command: { exitCode: null } })],
    ["a cut stream", JSON.stringify({ stream: "error", data: { code: "x", message: "y" } })],
    ["a page", "<html>"],
  ])("fails on %s instead of guessing", async (_, text) => {
    const { cloud } = client(copies, text);
    await cloud.list();
    await expect(
      cloud.execute("ses_1", { command: "ls", args: [], timeoutMs: 1000 }),
    ).rejects.toThrow();
  });
});

describe("the network of a copy", () => {
  const wide = [
    ["no policy", undefined],
    ["nothing", null],
    ["open", { mode: "allow-all" }],
    ["a mode it doesn't know", { mode: "default-allow" }],
    ["any host", { mode: "custom", allowedDomains: ["*"] }],
    ["another host", { mode: "custom", allowedDomains: [...listedHosts, "evil.example"] }],
    ["addresses beside the hosts", { mode: "custom", allowedDomains: [], allowedCIDRs: ["::/0"] }],
  ] as const;

  it("sends the listed hosts and reads the same choice back", () => {
    const listed = { kind: "listed", hosts: ["docs.acme.dev"] } as const;
    expect(networkPolicy(listed)).toEqual({ allow: [...listedHosts, "docs.acme.dev"] });
    expect(
      networkOf({ mode: "custom", allowedDomains: [...listedHosts, "docs.acme.dev"] }),
    ).toEqual(listed);
    expect(networkOf({ mode: "allow-all" })).toEqual({ kind: "anywhere" });
  });

  it.each(wide)("never keeps a new copy that answers with %s", async (_, networkPolicy) => {
    const answer = { sandbox: record({ networkPolicy }) };
    for (const make of ["create", "fork"] as const) {
      const { cloud, requests } = client(answer, answer, "");
      const made =
        make === "create"
          ? cloud.create(copy, choices, machine)
          : cloud.fork({ kind: "base", id: "base" }, copy, choices, machine);
      await expect(made).rejects.toThrow("wider network than you chose, so Satellite removed it");
      expect(requests.at(-1)).toMatchObject({
        method: "DELETE",
        path: `/v2/sandboxes/satellite-${id}`,
      });
    }
  });

  it.each(wide)("stops a copy that wakes or changes with %s", async (_, networkPolicy) => {
    const answer = { sandbox: record({ networkPolicy }) };
    const woken = client(answer, "");
    await expect(woken.cloud.wake({ ...copy, network: machine.network })).rejects.toThrow(
      "stopped",
    );
    const changed = client(answer, "");
    await expect(changed.cloud.tune(tuned, tuning)).rejects.toThrow("stopped");
    for (const { requests } of [woken, changed]) {
      expect(requests.at(-1)?.path).toBe("/v2/sandboxes/sessions/ses_1/stop");
    }
  });

  it("removes a new copy it can't confirm, and says when it couldn't", async () => {
    const untagged = { sandbox: record({ tags: undefined }) };
    await expect(
      client(untagged, untagged, "").cloud.create(copy, choices, machine),
    ).rejects.toThrow("removed it");
    await expect(
      client(untagged, new Error("offline")).cloud.create(copy, choices, machine),
    ).rejects.toThrow("may still be running");
  });

  it("removes only the copy it made or read, never one that took its name since", async () => {
    const open = { sandbox: record({ networkPolicy: { mode: "allow-all" } }) };
    const successor = { sandbox: record({ createdAt: 2 }) };
    const made = client(open, successor, "");
    const trouble = await made.cloud
      .create(copy, choices, machine)
      .catch((error: unknown) => error);
    expect(trouble).toBeInstanceOf(CloudTrouble);
    expect(trouble).toMatchObject({ undone: false, madeAt: 1 });
    const removed = client(open, open, "");
    await expect(removed.cloud.create(copy, choices, machine)).rejects.toMatchObject({
      undone: true,
      madeAt: 1,
    });
    const asked = client(successor, "");
    await expect(asked.cloud.remove(copy, 1)).rejects.toBeInstanceOf(CopyReplaced);
    await expect(client({ sandbox: record() }, "").cloud.remove(copy, 1)).resolves.toBeUndefined();
    for (const { requests } of [made, asked]) {
      expect(requests.map(({ method }) => method)).not.toContain("DELETE");
    }
    await expect(client().cloud.remove({ kind: "deck", id: "deck" }, null)).rejects.toThrow(
      "can't tell which copy",
    );
  });

  it("stops a woken or changed copy it can't confirm, and never removes it", async () => {
    const untagged = { sandbox: record({ tags: undefined }) };
    const woken = client(untagged, "");
    await expect(woken.cloud.wake({ ...copy, network: machine.network })).rejects.toThrow(
      "confirm that copy, so Satellite stopped it",
    );
    const altered = client(untagged, "");
    await expect(altered.cloud.tune(tuned, tuning)).rejects.toThrow("stopped it");
    for (const { requests } of [woken, altered]) {
      expect(requests).toHaveLength(2);
      expect(requests[1]?.path).toBe("/v2/sandboxes/sessions/ses_1/stop");
    }
  });

  it.each(["{}", "<html>", JSON.stringify({ session: { id: "ses_1" } })])(
    "stops a copy that is on when its new network can't be read from %s",
    async (answer) => {
      const { cloud, requests } = client(on, answer, "");
      await expect(cloud.tune(tuned, tuning)).rejects.toThrow("stopped it");
      expect(requests.at(-1)?.path).toBe("/v2/sandboxes/sessions/ses_1/stop");
    },
  );

  it.each([
    ["an error", { error: { code: "bad_request" } }],
    ["a page", "<html>"],
    ["another sandbox", { sandbox: record({ name: "satellite-deck" }) }],
  ])("never removes a copy because Vercel answered with %s", async (_, answer) => {
    const { cloud, requests } = client(answer);
    await expect(cloud.create(copy, choices, machine)).rejects.toThrow();
    expect(requests).toHaveLength(1);
  });

  it("stops a copy that should be confined, even when the list already showed it open", async () => {
    const open = { mode: "allow-all" };
    const settings = (kind: string) => ({
      ...record().tags,
      settings: `claude 30m expire ${kind}`,
    });
    const listed = { sandbox: record({ networkPolicy: open, tags: settings("listed") }) };
    const anywhere = { sandbox: record({ networkPolicy: open, tags: settings("anywhere") }) };
    const seen = { ...copy, network: { kind: "anywhere" } } as const;
    await expect(client(listed, "").cloud.wake(seen)).rejects.toThrow("stopped");
    expect(await client(anywhere).cloud.wake(seen)).toMatchObject({ confined: false });
  });

  it("never writes back a network that reads as open when only the quiet time changes", async () => {
    const open = { mode: "allow-all" };
    const { cloud, requests } = client({ sandbox: record({ networkPolicy: open }) });
    await cloud.tune({ ...tuned, network: { kind: "anywhere" } }, { quiet: "15m" });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.body).toEqual({
      tags: {
        ...{ satellite: "project", settings: "claude 15m expire listed", agents: "claude=2.1.0" },
        ...{ repository: "acme/shop", unpushed: "-" },
      },
    });
  });

  it("leaves out Vercel's own words when it refuses a call that carries values", async () => {
    const { cloud } = client(copies, new CloudRefusal(400, "Invalid args TOKEN=hunter2"));
    await cloud.list();
    const variables = [{ name: "TOKEN", value: "hunter2" }];
    const call = callKit(cloud, "ses_1", "variables", { variables }, 1000);
    await expect(call).rejects.toMatchObject({ status: 400, message: "Error 400." });
  });

  it("narrows the copy that is on even when the answer to the change is lost", async () => {
    const open = { ...tuned, network: { kind: "anywhere" } } as const;
    const policy = { mode: "custom", allowedDomains: [...listedHosts, "docs.acme.dev"] };
    const run = { id: "ses_1", status: "running", createdAt: 1, timeout: 1, networkPolicy: policy };
    const lost = client(copies, new Error("Vercel didn't answer."), { session: run });
    await lost.cloud.list();
    await expect(lost.cloud.tune(open, tuning)).rejects.toThrow("didn't answer");
    expect(lost.requests[2]).toMatchObject({
      path: "/v2/sandboxes/sessions/ses_1/network-policy",
      body: networkPolicy(machine.network),
    });
    for (const answer of ["<html>", { sandbox: record({ name: "satellite-deck" }) }]) {
      const read = client(copies, answer, { session: run });
      await read.cloud.list();
      await expect(read.cloud.tune(open, tuning)).rejects.toThrow();
      expect(read.requests[2]).toMatchObject({
        path: "/v2/sandboxes/sessions/ses_1/network-policy",
        body: networkPolicy(machine.network),
      });
    }
    const refused = client(new CloudRefusal(400, "no"));
    await expect(refused.cloud.tune(open, tuning)).rejects.toThrow("no");
    const widened = client(new Error("Vercel didn't answer."));
    const wider = widened.cloud.tune(tuned, { network: { kind: "anywhere" } });
    await expect(wider).rejects.toThrow("didn't answer");
    expect([refused.requests.length, widened.requests.length]).toEqual([1, 1]);
  });

  it("changes a copy that is on right away, or says it kept the old network", async () => {
    const run = (networkPolicy: unknown) => ({
      session: { id: "ses_1", status: "running", createdAt: 1, timeout: 1, networkPolicy },
    });
    const kept = { mode: "custom", allowedDomains: [...listedHosts, "docs.acme.dev"] };
    const applied = client(on, run(kept));
    await applied.cloud.tune(tuned, tuning);
    expect(applied.requests[1]).toMatchObject({
      path: "/v2/sandboxes/sessions/ses_1/network-policy",
      body: networkPolicy(machine.network),
    });
    await expect(
      client(on, run({ mode: "allow-all" }), "").cloud.tune(tuned, tuning),
    ).rejects.toThrow("stopped");
    const busy = new CloudRefusal(500, "busy");
    const same = client(on, busy, run(kept));
    expect(await same.cloud.tune(tuned, tuning)).toMatchObject({ id });
    expect(same.requests).toHaveLength(3);
    const opening = { network: { kind: "anywhere" } } as const;
    const narrower = client(
      { sandbox: record({ networkPolicy: { mode: "allow-all" } }) },
      busy,
      run(kept),
    );
    await expect(narrower.cloud.tune(tuned, opening)).rejects.toThrow("kept its old network");
    for (const answer of [run({ mode: "allow-all" }), run(undefined), "", busy]) {
      const unsure = client(on, busy, answer);
      const stops: string[] = [];
      const undo: CloudSend = ({ path }) => Promise.resolve(String(stops.push(path)));
      const cloud = createCloudClient(unsure.send, undefined, undo);
      await expect(cloud.tune(tuned, tuning)).rejects.toThrow("so Satellite stopped it");
      expect(stops).toEqual(["/v2/sandboxes/sessions/ses_1/stop"]);
    }
    const slept = client(on, new CloudRefusal(410, "stopped"));
    expect(await slept.cloud.tune(tuned, tuning)).toMatchObject({ id });
  });
});
