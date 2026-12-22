import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { BridgeOwner } from "../bridge/registry.ts";
import type { WatcherNews } from "./watch-plan.ts";
import { createWatch, type WatcherChild } from "./watch-service.ts";

function fakeChild() {
  let news: (each: WatcherNews) => void = () => undefined;
  let exit: () => void = () => undefined;
  const posted: string[][] = [];
  const child: WatcherChild = {
    post: (plan) => posted.push(plan.map(({ root }) => root)),
    onNews: (listener) => {
      news = listener;
    },
    onExit: (listener) => {
      exit = listener;
    },
    kill: () => undefined,
  };
  return {
    child,
    posted,
    tell: (each: WatcherNews) => {
      news(each);
    },
    exit: () => {
      exit();
    },
  };
}

function clock() {
  let at = 0;
  const timers: { due: number; run: () => void }[] = [];
  return {
    now: () => at,
    after: (ms: number, run: () => void) => {
      const timer = { due: at + ms, run };
      timers.push(timer);
      return () => {
        timers.splice(timers.indexOf(timer), 1);
      };
    },
    advance(ms: number) {
      at += ms;
      for (const timer of timers.filter((each) => each.due <= at)) {
        timers.splice(timers.indexOf(timer), 1);
        timer.run();
      }
    },
  };
}

function page() {
  const emitted: unknown[] = [];
  const owner: BridgeOwner = {
    id: 1,
    emit: (_event, payload) => {
      emitted.push(payload);
    },
    onGone: () => undefined,
  };
  return { owner, emitted };
}

const a = randomUUID();
const b = randomUUID();
const projects = [
  { id: a, path: "/code/a", workspaces: [] },
  { id: b, path: "/code/b", workspaces: [] },
];

describe("createWatch", () => {
  it("tells pages which projects changed, at most once a second, and which are live", async () => {
    const time = clock();
    const first = fakeChild();
    const watch = createWatch({ fork: () => first.child, ...time });
    const { owner, emitted } = page();
    expect(await watch.handlers["watch.start"]({}, owner)).toEqual({ live: [] });
    watch.watchProjects(projects);
    expect(first.posted).toEqual([["/code/a", "/code/b"]]);
    first.tell({ kind: "watching", root: "/code/a" });
    first.tell({ kind: "watching", root: "/code/b" });
    time.advance(150);
    expect(emitted.at(-1)).toEqual({ changed: [a, b].sort(), live: [a, b].sort() });
    first.tell({ kind: "changed", root: "/code/a" });
    time.advance(150);
    expect(emitted).toHaveLength(1);
    time.advance(850);
    expect(emitted.at(-1)).toEqual({ changed: [a], live: [a, b].sort() });
    first.tell({ kind: "error", root: "/code/b" });
    time.advance(1000);
    expect(emitted.at(-1)).toEqual({ changed: [b], live: [a] });
  });

  it("tells only projects still planned, so a removed one never crowds out the rest", () => {
    const time = clock();
    const first = fakeChild();
    const watch = createWatch({ fork: () => first.child, ...time });
    const { owner, emitted } = page();
    void watch.handlers["watch.start"]({}, owner);
    watch.watchProjects(projects);
    first.tell({ kind: "watching", root: "/code/a" });
    first.tell({ kind: "watching", root: "/code/b" });
    watch.watchProjects(projects.slice(1));
    time.advance(1000);
    expect(emitted.at(-1)).toEqual({ changed: [b], live: [b] });
  });

  it("never calls a project live when its git folder sits outside the watch", async () => {
    const base = await mkdtemp(join(tmpdir(), "satellite-watch-"));
    const [plain, linked] = [join(base, "plain"), join(base, "linked")];
    await mkdir(join(plain, ".git"), { recursive: true });
    await mkdir(linked);
    await writeFile(join(linked, ".git"), "gitdir: ../elsewhere\n");
    const first = fakeChild();
    const watch = createWatch({ fork: () => first.child });
    const { owner } = page();
    watch.watchProjects([
      { id: a, path: plain, workspaces: [] },
      { id: b, path: linked, workspaces: [] },
    ]);
    first.tell({ kind: "watching", root: plain });
    first.tell({ kind: "watching", root: linked });
    await vi.waitFor(async () => {
      expect(await watch.handlers["watch.start"]({}, owner)).toEqual({ live: [a] });
    });
    watch.stop();
  });

  it("starts the watcher again after it dies, telling pages what it lost meanwhile", () => {
    const time = clock();
    const first = fakeChild();
    const second = fakeChild();
    let made = 0;
    const watch = createWatch({
      fork: () => {
        made += 1;
        return made === 1 ? first.child : second.child;
      },
      ...time,
    });
    const { owner, emitted } = page();
    void watch.handlers["watch.start"]({}, owner);
    watch.watchProjects(projects.slice(0, 1));
    first.tell({ kind: "watching", root: "/code/a" });
    time.advance(1000);
    first.exit();
    time.advance(1000);
    expect(emitted.at(-1)).toEqual({ changed: [a], live: [] });
    time.advance(5000);
    expect(made).toBe(2);
    expect(second.posted).toEqual([["/code/a"]]);
    const told = emitted.length;
    first.tell({ kind: "watching", root: "/code/a" });
    time.advance(1000);
    expect(emitted).toHaveLength(told);
  });

  it("passes changed files of a data folder and rescans it whenever its watch starts", () => {
    const first = fakeChild();
    const second = fakeChild();
    const time = clock();
    let made = 0;
    const watch = createWatch({
      fork: () => {
        made += 1;
        return made === 1 ? first.child : second.child;
      },
      ...time,
    });
    const told: (string[] | undefined)[] = [];
    watch.watchFiles(["/data/root"], (_root, paths) => told.push(paths));
    first.tell({ kind: "watching", root: "/data/root" });
    first.tell({ kind: "files", root: "/data/root", paths: ["/data/root/shared/a.md"] });
    first.tell({ kind: "files", root: "/elsewhere", paths: ["/elsewhere/b.md"] });
    first.exit();
    time.advance(5000);
    expect(second.posted).toEqual([["/data/root"]]);
    second.tell({ kind: "watching", root: "/data/root" });
    expect(told).toEqual([undefined, ["/data/root/shared/a.md"], undefined]);
  });
});
