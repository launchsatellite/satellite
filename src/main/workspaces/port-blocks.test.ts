import { mkdtemp, readFile, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createPortBlocks, freeBlock, portBlocks } from "./port-blocks.ts";

const projectId = "0b9d6c1e-2f3a-4b5c-8d7e-9f0a1b2c3d4e";
const otherProject = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const workspace = "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a";
const main = { projectId, workspace: "main" } as const;
const made = { projectId, workspace } as const;
const otherMain = { projectId: otherProject, workspace: "main" } as const;

async function newHome(): Promise<string> {
  return realpath(await mkdtemp(join(tmpdir(), "satellite-ports-")));
}

describe("freeBlock", () => {
  it("answers the lowest block nobody holds, and none once every block is held", () => {
    expect(freeBlock(new Set())).toBe(20_000);
    expect(freeBlock(new Set([20_000, 20_020]))).toBe(20_010);
    const all = Array.from({ length: portBlocks.count }, (_, index) => 20_000 + index * 10);
    expect(freeBlock(new Set(all.slice(0, -1)))).toBe(23_990);
    expect(freeBlock(new Set(all))).toBeUndefined();
  });
});

describe("createPortBlocks", () => {
  it("gives workspaces asking at once, across projects, a block each", async () => {
    const blocks = createPortBlocks(await newHome());
    const ports = await Promise.all(
      [main, made, otherMain, main].map((ref) => blocks.blockOf(ref)),
    );
    expect(ports).toEqual([20_000, 20_010, 20_020, 20_000]);
  });

  it("a workspace keeps its block after a restart", async () => {
    const home = await newHome();
    const blocks = createPortBlocks(home);
    await blocks.blockOf(main);
    expect(await blocks.blockOf(made)).toBe(20_010);
    const restarted = createPortBlocks(home);
    expect(await restarted.blockOf(made)).toBe(20_010);
    expect(await restarted.blockOf(otherMain)).toBe(20_020);
  });

  it("an archived workspace's block goes to the next workspace that asks, the others keep theirs", async () => {
    const home = await newHome();
    const blocks = createPortBlocks(home);
    await blocks.blockOf(main);
    await blocks.blockOf(made);
    await blocks.blockOf(otherMain);
    await blocks.keepOnly([main, otherMain]);
    const later = { projectId, workspace: randomUUID() };
    expect(await blocks.blockOf(later)).toBe(20_010);
    expect(await blocks.blockOf(otherMain)).toBe(20_020);
    expect(await createPortBlocks(home).blockOf(later)).toBe(20_010);
  });

  it("answers no block once all are held, and the held ones stay", async () => {
    const home = await newHome();
    const held = Array.from({ length: portBlocks.count }, (_, index) => ({
      projectId,
      workspace: index === 0 ? "main" : randomUUID(),
      port: 20_000 + index * 10,
    }));
    await writeFile(join(home, "ports.json"), JSON.stringify({ version: 1, blocks: held }));
    const blocks = createPortBlocks(home);
    expect(await blocks.blockOf(otherMain)).toBeUndefined();
    expect(await blocks.blockOf(main)).toBe(20_000);
    await blocks.keepOnly([main, otherMain]);
    expect(await blocks.blockOf(otherMain)).toBe(20_010);
  });

  it("a file that shares one block between two workspaces is set aside", async () => {
    const home = await newHome();
    const shared = [
      { ...main, port: 20_000 },
      { ...made, port: 20_000 },
    ];
    await writeFile(join(home, "ports.json"), JSON.stringify({ version: 1, blocks: shared }));
    const blocks = createPortBlocks(home);
    expect(await blocks.blockOf(made)).toBe(20_000);
    expect(await blocks.blockOf(main)).toBe(20_010);
  });

  it("a file from a newer Satellite stays byte for byte", async () => {
    const home = await newHome();
    const newer = JSON.stringify({ version: 2, ranges: [] });
    await writeFile(join(home, "ports.json"), newer);
    const blocks = createPortBlocks(home);
    expect(await blocks.blockOf(main)).toBe(20_000);
    expect(await blocks.blockOf(main)).toBe(20_000);
    expect(await readFile(join(home, "ports.json"), "utf8")).toBe(newer);
  });
});
