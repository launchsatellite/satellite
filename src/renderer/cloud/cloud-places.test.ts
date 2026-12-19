import { describe, expect, it } from "vitest";
import type { CloudCopyView } from "../../shared/bridge-contract.ts";
import { cloudPlace, copiesOfProjects } from "./cloud-places.ts";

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
  step: null,
  problem: null,
  workspaces: [],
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
