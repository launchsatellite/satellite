import { describe, expect, it } from "vitest";
import type { CloudCopyView, CloudView } from "../../shared/bridge-contract.ts";
import { cloudPlace, copiesOfProjects, stillReads } from "./cloud-places.ts";

const copy: CloudCopyView = {
  id: "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11",
  repository: "Acme/Shop",
  agent: "claude",
  size: 2,
  quiet: "30m",
  state: "asleep",
  working: false,
  unpushed: "",
  since: 0,
  sleepsAt: null,
  stopsAt: null,
  keep: false,
  network: { kind: "listed", hosts: [] },
  confined: true,
  deletedAt: null,
  setup: null,
  variables: null,
  github: null,
  step: null,
  problem: null,
  workspaces: [],
  agents: [],
  sessions: [],
};

describe("cloud places", () => {
  it("shows one main workspace, asleep or when a copy lists several", () => {
    const { workspaces } = cloudPlace(copy);
    expect(workspaces.map(({ key }) => key)).toEqual(["main"]);
    const [main] = workspaces;
    if (main === undefined) throw new Error("no workspace");
    const twice = { ...copy, workspaces: [main, { ...main, branch: "other" }] };
    expect(cloudPlace(twice).workspaces).toEqual([main]);
  });

  it("pairs a copy with the project of the same remote, and only one", () => {
    const { paired, alone } = copiesOfProjects(
      [copy, { ...copy, id: "1b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11" }],
      new Map([
        ["shop", "acme/shop"],
        ["site", "acme/site"],
      ]),
    );
    expect([...paired].map(([id, one]) => [id, one.id])).toEqual([["shop", copy.id]]);
    expect(alone).toHaveLength(1);
  });
});

describe("whether the cloud is still being read", () => {
  it("waits only until the copies, or the lack of them, are known", () => {
    const cloud = (account: CloudView["account"], read: boolean): CloudView => ({
      ...{ account, base: { state: "none" }, web: { state: "none" }, working: null, problem: null },
      copies: { read, problem: null, list: [] },
    });
    const connected = (hasTeam: boolean): CloudView["account"] => ({
      ...{ state: "connected", account: "octocat", teams: [], problem: null },
      team: hasTeam
        ? {
            ...{ id: "team_1", name: "Acme", plan: "pro", others: [], more: 0 },
            ...{ people: null, trusted: true },
          }
        : null,
    });
    expect(stillReads(undefined)).toBe(true);
    expect(stillReads(null)).toBe(false);
    expect(stillReads(cloud({ state: "reading" }, false))).toBe(true);
    expect(stillReads(cloud(connected(true), false))).toBe(true);
    expect(stillReads(cloud(connected(true), true))).toBe(false);
    expect(stillReads(cloud(connected(false), false))).toBe(false);
  });
});
