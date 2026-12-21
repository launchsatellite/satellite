import { mkdir, mkdtemp, readdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectView } from "../../shared/bridge-contract.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import { AbandonedRun, ToolStopped, type runTool } from "../platform/tools.ts";
import { createProjectClone } from "./project-clone.ts";

const owner = { id: 1, emit: () => undefined, onGone: () => undefined };
const done = { exitCode: 0, stdout: "", stderr: "" };
const refused = { exitCode: 128, stdout: "", stderr: "fatal: could not read Username" };

let home = "";
let code = "";
let held: string[] = [];

function viewOf(folder: string): ProjectView {
  return { id: "p", name: "site", parent: "code", folder, missing: null, workspaces: [] };
}

function writing(end: () => ReturnType<typeof runTool>): typeof runTool {
  return async (_tool, args) => {
    await writeFile(join(args.at(-1) ?? "", "half"), "half a clone");
    return end();
  };
}

function cloner(
  run: typeof runTool,
  options: { shown?: boolean; refuses?: string; onHold?: () => void } = {},
) {
  const { handlers, stop } = createProjectClone({
    shown: options.shown ?? true,
    home,
    choose: () => Promise.resolve(code),
    add: (folder) =>
      options.refuses === undefined
        ? Promise.resolve(viewOf(folder))
        : Promise.reject(new BridgeFailure("limit", options.refuses)),
    hold: (folder) => {
      held.push(folder);
      options.onHold?.();
      return Promise.resolve(() => {
        held = held.filter((path) => path !== folder);
      });
    },
    run,
  });
  return {
    clone: (repository: string) => handlers["cloud.clone"]({ repository }, owner),
    cancel: () => handlers["cloud.clone-cancel"]({}, owner),
    stop,
  };
}

beforeEach(async () => {
  held = [];
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const base = await realpath(await mkdtemp(join(tmpdir(), "satellite-project-clone-")));
  home = join(base, "home");
  code = join(base, "code");
  await mkdir(home);
  await mkdir(code);
});

describe("cloning a cloud project", () => {
  it("gives git only fixed options before the address and an absolute folder after it", async () => {
    const run = vi.fn<typeof runTool>(() => Promise.resolve(done));
    expect(await cloner(run).clone("acme/-x")).toMatchObject({ outcome: "cloned" });
    const args = run.mock.calls[0]?.[1] ?? [];
    expect(args.slice(args.indexOf("clone"))).toEqual([
      ...["clone", "--quiet", "--no-recurse-submodules", "--"],
      ...["https://github.com/acme/-x.git", join(code, "-x")],
    ]);
  });

  it("makes no folder for a name that isn't safe, inside Satellite's home or while it is off", async () => {
    const run = vi.fn<typeof runTool>();
    for (const repository of ["acme/.git", "acme/.GIT", "acme/a."]) {
      await expect(cloner(run).clone(repository)).rejects.toThrow("can't be named");
    }
    await expect(cloner(run, { shown: false }).clone("acme/site")).rejects.toThrow();
    expect(await readdir(code)).toEqual([]);
    code = join(home, "worktrees");
    await mkdir(code);
    await expect(cloner(run).clone("acme/site")).rejects.toThrow("belongs to Satellite");
    expect(await readdir(code)).toEqual([]);
    expect(run).not.toHaveBeenCalled();
  });

  it("leaves a folder that was already there as it is", async () => {
    const run = vi.fn<typeof runTool>();
    await mkdir(join(code, "site"));
    await writeFile(join(code, "site", "mine"), "mine");
    await expect(cloner(run).clone("acme/site")).rejects.toThrow("already exists");
    expect(await readFile(join(code, "site", "mine"), "utf8")).toBe("mine");
    expect(run).not.toHaveBeenCalled();
  });

  it("tries ssh once, then removes the folder it made and nothing beside it", async () => {
    await writeFile(join(code, "mine"), "mine");
    const run = vi.fn<typeof runTool>(() => Promise.resolve(refused));
    await expect(cloner(run).clone("acme/site")).rejects.toThrow("Git couldn't clone acme/site");
    expect(run.mock.calls.map(([, args]) => args.at(-2))).toEqual([
      "https://github.com/acme/site.git",
      "git@github.com:acme/site.git",
    ]);
    expect(await readdir(code)).toEqual(["mine"]);
  });

  it("doesn't blame the network or try ssh when git fetched the project but couldn't write it", async () => {
    const run = vi.fn(writing(() => Promise.resolve(refused)));
    await expect(cloner(run).clone("acme/site")).rejects.toThrow("couldn't write its files");
    expect(run).toHaveBeenCalledTimes(1);
    expect(await readdir(code)).toEqual([]);
  });

  it("removes the folder of a canceled clone only once git has ended", async () => {
    const ended = Promise.withResolvers<undefined>();
    const started = Promise.withResolvers<undefined>();
    const { clone, cancel, stop } = cloner(
      writing(async () => {
        started.resolve(undefined);
        await ended.promise;
        throw new ToolStopped("git was stopped", "stopped");
      }),
    );
    const answer = clone("acme/site");
    await started.promise;
    await expect(clone("acme/other")).rejects.toThrow("still cloning");
    await cancel();
    expect(await readdir(code)).toEqual(["site"]);
    expect(held).toEqual([join(code, "site")]);
    ended.resolve(undefined);
    await stop();
    expect(await answer).toEqual({ outcome: "canceled" });
    expect(held).toEqual([]);
    await expect(clone("acme/site")).rejects.toThrow("is closing");
    expect(await readdir(code)).toEqual([]);
  });

  it("starts no git for a clone that was stopped while its folder was being made", async () => {
    const run = vi.fn<typeof runTool>(() => Promise.resolve(done));
    const { clone, cancel } = cloner(run, { onHold: () => void cancel() });
    expect(await clone("acme/site")).toEqual({ outcome: "canceled" });
    expect(run).not.toHaveBeenCalled();
    expect(await readdir(code)).toEqual([]);
  });

  it("adds nothing that took the place of the clone it made", async () => {
    const swapped: typeof runTool = async (_tool, args) => {
      const folder = args.at(-1) ?? "";
      await rename(folder, `${folder}-moved`);
      await mkdir(folder);
      return done;
    };
    await expect(cloner(swapped).clone("acme/site")).rejects.toThrow("Something else took");
    expect(await readdir(code)).toEqual(["site", "site-moved"]);
  });

  it("leaves the folder while git may still write to it, and one that took its place", async () => {
    const exited = Promise.withResolvers<undefined>();
    const stuck = writing(() =>
      Promise.reject(new AbandonedRun("git was stopped", exited.promise)),
    );
    await expect(cloner(stuck).clone("acme/site")).rejects.toThrow("Delete that folder");
    expect(held).toEqual([join(code, "site")]);
    exited.resolve(undefined);
    await vi.waitFor(() => {
      expect(held).toEqual([]);
    });
    expect(await readdir(join(code, "site"))).toEqual(["half"]);
    let swaps = 0;
    const swapped: typeof runTool = async (_tool, args) => {
      const folder = args.at(-1) ?? "";
      swaps += 1;
      await rename(folder, `${folder}-${String(swaps)}`);
      await mkdir(folder);
      return refused;
    };
    await expect(cloner(swapped).clone("acme/shop")).rejects.toThrow("couldn't clone");
    expect(await readdir(code)).toContain("shop");
  });

  it("keeps a finished clone that can't be added and says where it is", async () => {
    const full = cloner(
      writing(() => Promise.resolve(done)),
      { refuses: "Satellite holds up to 200 projects." },
    );
    await expect(full.clone("acme/site")).rejects.toThrow(/is cloned into .*site.* 200 projects/);
    expect(await readdir(code)).toEqual(["site"]);
  });
});
