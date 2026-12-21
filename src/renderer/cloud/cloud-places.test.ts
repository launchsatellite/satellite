import { describe, expect, it } from "vitest";
import type { CloudCopyView, CloudView } from "../../shared/bridge-contract.ts";
import {
  aloneInOrder,
  cloudPlace,
  copiesOfProjects,
  lastSeen,
  nothingSeen,
  seenAfter,
  stillReads,
} from "./cloud-places.ts";
import { deckCopyId, deckId } from "../../shared/deck.ts";
import { isOpen } from "./cloud-words.ts";

const copy: CloudCopyView = {
  id: "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11",
  repository: "Acme/Shop",
  agent: "claude",
  size: 2,
  quiet: "30m",
  state: "asleep",
  madeAt: 1,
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

  it("pairs the Deck's copy with the Deck, whatever workspaces it reports", () => {
    const [main] = cloudPlace(copy).workspaces;
    if (main === undefined) throw new Error("no workspace");
    const workspaces = [
      { ...main, branch: "x" },
      { ...main, key: copy.id },
    ];
    const deck = { ...copy, id: deckCopyId, repository: null, workspaces };
    const { paired, alone } = copiesOfProjects([copy, deck], new Map());
    expect([...paired]).toEqual([[deckId, deck]]);
    expect(alone).toEqual([copy]);
    const place = cloudPlace(deck);
    expect(place).toMatchObject({ id: deckCopyId, name: "Deck", parent: "" });
    expect(place.workspaces.map(({ key, branch }) => [key, branch])).toEqual([["main", null]]);
  });

  it("keeps the cloud-only copies in one order however Vercel lists them", () => {
    const named = (id: string, repository: string) => ({ ...copy, id, repository });
    const copies = [named("2", "acme/shop"), named("1", "acme/shop"), named("3", "acme/api")];
    const order = (list: typeof copies) => aloneInOrder(list).map(({ id }) => id);
    expect(order(copies)).toEqual(["3", "1", "2"]);
    expect(order(copies.toReversed())).toEqual(["3", "1", "2"]);
  });
});

describe("a copy as Satellite last saw it", () => {
  it("is never open, so nothing starts or reads in it while Vercel is signed out", () => {
    const steps = [null, "start", "github", "clone", "setup", "ready", "failed"] as const;
    for (const state of ["making", "on", "waking", "stopping", "asleep", "failed"] as const) {
      for (const step of steps) {
        const seen = lastSeen({ ...copy, state, step, working: true, since: 5, sleepsAt: 9 });
        expect(isOpen(seen)).toBe(false);
        expect(seen).toMatchObject({ state, working: false, since: 0, sleepsAt: null });
      }
    }
  });
});

describe("the copies kept for when Vercel is signed out", () => {
  const cloud = (
    account: CloudView["account"],
    list: readonly CloudCopyView[] | null,
  ): CloudView => ({
    ...{ account, base: { state: "none" }, web: { state: "none" }, working: null, problem: null },
    copies: { read: list !== null, problem: null, list: [...(list ?? [])] },
  });
  const connected = (account: string, id: string | null): CloudView["account"] => ({
    ...{ state: "connected", account, teams: [], problem: null },
    team:
      id === null
        ? null
        : { id, name: id, plan: "pro", others: [], more: 0, people: null, trusted: true },
  });
  const signedOut = cloud({ state: "signed-out", problem: null }, null);
  const kept = (...views: CloudView[]) => views.reduce(seenAfter, nothingSeen).list;
  const mine = cloud(connected("octocat", "team_1"), [copy]);

  it("outlast a plain sign-out, which passes through the same team unread", () => {
    expect(kept(mine, cloud(connected("octocat", "team_1"), null), signedOut)).toEqual([copy]);
  });

  it("are the new team's after a switch, and nobody's when that one is never read", () => {
    const other = { ...copy, id: "1b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11" };
    const unread = cloud(connected("octocat", "team_2"), null);
    const read = cloud(connected("octocat", "team_2"), [other]);
    expect(kept(mine, unread, read, signedOut)).toEqual([other]);
    expect(kept(mine, unread, signedOut)).toEqual([]);
    expect(kept(mine, cloud(connected("octocat", null), [copy]), signedOut)).toEqual([]);
    expect(kept(mine, cloud(connected("hubot", "team_1"), null), signedOut)).toEqual([]);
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
