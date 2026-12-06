import { mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createStoreQueue,
  dataFolder,
  storeFingerprint,
  storeList,
  storeRead,
  storeRemove,
  storeWrite,
  type StorePlace,
} from "./extension-store.ts";

const project = "6f1c2a7e-3b4d-4c5e-9f60-718293a4b5c6";

async function places(): Promise<{ own: StorePlace; shared: StorePlace; home: string }> {
  const home = await mkdtemp(join(tmpdir(), "extension-store-"));
  return {
    home,
    own: { home, id: "acme.notes", project },
    shared: { home, id: "acme.notes", project: null },
  };
}

describe("extension store", () => {
  it("keeps a project's files apart from the shared ones", async () => {
    const { own, shared, home } = await places();
    expect(await storeRead(own, "note.md")).toBeNull();
    await storeWrite(own, "note.md", "project note");
    await storeWrite(shared, "note.md", "shared note");
    expect(await storeRead(own, "note.md")).toBe("project note");
    expect(await storeRead(shared, "note.md")).toBe("shared note");
    expect(await storeList(own)).toEqual(["note.md"]);
    await writeFile(join(dataFolder(home, "acme.notes"), project, "Other.bin"), "x");
    expect(await storeList(own)).toEqual(["note.md"]);
    await storeRemove(own, "note.md");
    await storeRemove(own, "note.md");
    expect(await storeRead(own, "note.md")).toBeNull();
    expect(await storeRead(shared, "note.md")).toBe("shared note");
  });

  it("refuses names that are not plain lowercase files of the three kinds", async () => {
    const { own } = await places();
    for (const name of [
      "../x.md",
      "Note.md",
      "note.html",
      ".note.md",
      "a/b.md",
      `${"a".repeat(62)}.md`,
      `${"a".repeat(60)}.json`,
    ]) {
      await expect(storeWrite(own, name, "x"), name).rejects.toMatchObject({ code: "refused" });
    }
  });

  it("refuses a file over 1 MiB and a full folder", async () => {
    const { own, home } = await places();
    const folder = join(dataFolder(home, "acme.notes"), project);
    await mkdir(folder, { recursive: true });
    await expect(storeWrite(own, "big.txt", "é".repeat(524_289))).rejects.toMatchObject({
      code: "limit",
    });
    for (let index = 0; index < 1000; index += 1) {
      await writeFile(join(folder, `n${String(index)}.txt`), "");
    }
    await storeWrite(own, "n0.txt", "replacing keeps the count");
    await expect(storeWrite(own, "one-more.txt", "")).rejects.toMatchObject({ code: "limit" });
  });

  it("refuses to read a stored file over 1 MiB, whatever its size said before", async () => {
    const { own, home } = await places();
    const folder = join(dataFolder(home, "acme.notes"), project);
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "big.txt"), "x".repeat(1_048_577));
    await expect(storeRead(own, "big.txt")).rejects.toMatchObject({ code: "limit" });
  });

  it.skipIf(process.platform === "win32")("never reads through a link", async () => {
    const { own, home } = await places();
    const folder = join(dataFolder(home, "acme.notes"), project);
    await mkdir(folder, { recursive: true });
    await writeFile(join(home, "secret.txt"), "secret");
    await symlink(join(home, "secret.txt"), join(folder, "leak.txt"));
    await expect(storeRead(own, "leak.txt")).rejects.toThrow();
  });

  it("answers a read queued after a write with the written text", async () => {
    const { own } = await places();
    const inOrder = createStoreQueue();
    await storeWrite(own, "note.md", "before");
    const written = "x".repeat(500_000);
    const write = inOrder("acme.notes", () => storeWrite(own, "note.md", written));
    const read = inOrder("acme.notes", () => storeRead(own, "note.md"));
    const failed = inOrder("acme.notes", () => storeWrite(own, "Bad.md", ""));
    const after = inOrder("acme.notes", () => storeRead(own, "note.md"));
    await write;
    expect(await read).toBe(written);
    await expect(failed).rejects.toMatchObject({ code: "refused" });
    expect(await after).toBe(written);
  });

  it("fingerprints content so the same text reads as no change", async () => {
    const { own } = await places();
    expect(await storeFingerprint(own, "a.md")).toBe("gone");
    await storeWrite(own, "a.md", "one");
    const first = await storeFingerprint(own, "a.md");
    await storeWrite(own, "a.md", "one");
    expect(await storeFingerprint(own, "a.md")).toBe(first);
  });
});
