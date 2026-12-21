import { describe, expect, it } from "vitest";
import type { CloudCopyView } from "../../shared/bridge-contract.ts";
import { copyTabChanges } from "./copy-tabs.ts";

const session = (id: string, more: object = {}): CloudCopyView["sessions"][number] => ({
  ...{ id, program: "claude", agent: "claude", workspace: "main", title: "", state: "running" },
  ...{
    status: "working",
    failure: null,
    reported: false,
    since: 1,
    activeAt: 1,
    createdAt: 1,
    places: [],
  },
  ...more,
});
const copy = (more: Partial<CloudCopyView> = {}): CloudCopyView => ({
  ...{ id: "copy", repository: "acme/shop", agent: "claude", size: 2, quiet: "30m" },
  ...{
    state: "on",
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
    step: "ready",
    problem: null,
    workspaces: [],
    agents: [],
  },
  sessions: [session("one")],
  ...more,
});
const tab = (terminalId: string, projectId = "copy", detached = false, listed = false) => ({
  terminalId,
  workspace: { projectId },
  detached,
  listed,
});
const none = new Set<string>();
const ids = (copies: CloudCopyView[], closed = none) =>
  copyTabChanges([], none, copies, closed).added.map(({ session: { id } }) => id);

describe("the tabs of a cloud copy", () => {
  it("offers what runs there and what can resume, but nothing closed or ended", () => {
    const sessions = [
      session("one"),
      session("two", { state: "asleep" }),
      session("three", { state: "asleep", program: "shell" }),
      session("four", { state: "ended" }),
      session("five"),
    ];
    expect(ids([copy({ sessions })], new Set(["five"]))).toEqual(["one", "two"]);
    expect(ids([copy({ sessions, state: "asleep" })])).toEqual([]);
  });

  it("drops a copy's tabs once it sleeps or is gone, and leaves local ones alone", () => {
    const tabs = [tab("one"), tab("mine", "local")];
    const asleep = copyTabChanges(tabs, none, [copy({ state: "asleep" })], none);
    expect([...asleep.dropped]).toEqual(["one"]);
    expect([...copyTabChanges(tabs, new Set(["copy"]), [], none).dropped]).toEqual(["one"]);
    expect(copyTabChanges(tabs, none, [copy({ state: "stopping" })], none).dropped.size).toBe(0);
  });

  it("calls a connected session over only when the copy says so", () => {
    const tabs = [tab("one", "copy", false, true), tab("gone", "copy", false, true), tab("new")];
    const ended = (sessions: CloudCopyView["sessions"]) => [
      ...copyTabChanges(tabs, none, [copy({ sessions })], none).ended,
    ];
    expect(ended([session("one"), session("gone")])).toEqual([]);
    expect(ended([session("one", { state: "ended" })])).toEqual(["one", "gone"]);
    const asleep = copyTabChanges(tabs, none, [copy({ state: "stopping" })], none);
    expect(asleep.ended.size).toBe(0);
  });

  it("never lets a copy speak for a tab that isn't its own", () => {
    const tabs = [tab("mine", "local"), tab("new"), tab("left", "copy", true)];
    const claims = copy({ sessions: [session("mine", { status: "needs-you" })] });
    const { added, dropped, heard } = copyTabChanges(tabs, none, [claims], none);
    expect(added).toEqual([]);
    expect([...heard.keys()]).toEqual([]);
    expect([...dropped]).toEqual(["left"]);
  });
});
