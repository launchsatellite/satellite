import { mkdir, mkdtemp, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { describe, expect, it } from "vitest";
import { ZipFile } from "yazl";
import { unpackArchive } from "./archive.ts";

interface Item {
  name: string;
  data?: Buffer;
  mode?: number;
}

async function archive(items: readonly Item[], rename?: [string, string]): Promise<string> {
  const zip = new ZipFile();
  for (const { name, data = Buffer.from(name), mode } of items) {
    zip.addBuffer(data, name, mode === undefined ? {} : { mode });
  }
  zip.end();
  let bytes = await buffer(zip.outputStream);
  if (rename !== undefined) {
    bytes = Buffer.from(bytes.toString("latin1").replaceAll(...rename), "latin1");
  }
  const folder = await mkdtemp(join(tmpdir(), "archive-"));
  const file = join(folder, "extension.zip");
  await writeFile(file, bytes);
  return file;
}

async function unpacked(file: string): Promise<{ into: string; outcome: Promise<void> }> {
  const into = join(await mkdtemp(join(tmpdir(), "archive-into-")), "files");
  await mkdir(into);
  return { into, outcome: unpackArchive(file, into) };
}

describe("unpackArchive", () => {
  it("writes the regular files and folders of a good archive", async () => {
    const { into, outcome } = await unpacked(
      await archive([{ name: "satellite-extension.json" }, { name: "assets/app.js" }]),
    );
    await outcome;
    expect(await readFile(join(into, "assets", "app.js"), "utf8")).toBe("assets/app.js");
    expect((await readdir(into)).sort()).toEqual(["assets", "satellite-extension.json"]);
  });

  it.skipIf(process.platform === "win32")(
    "keeps a program runnable and never its other special bits",
    async () => {
      const { into, outcome } = await unpacked(
        await archive([
          { name: "helper", mode: 0o107755 },
          { name: "group-only", mode: 0o100675 },
          { name: "app.js", mode: 0o100644 },
        ]),
      );
      await outcome;
      const modeOf = async (name: string) => (await stat(join(into, name))).mode & 0o7111;
      expect((await modeOf("helper")) & 0o7100).toBe(0o100);
      expect(await modeOf("group-only")).toBe(0);
      expect(await modeOf("app.js")).toBe(0);
    },
  );

  it("refuses a link inside the archive", async () => {
    const { outcome } = await unpacked(
      await archive([{ name: "link", data: Buffer.from("/etc/passwd"), mode: 0o120777 }]),
    );
    await expect(outcome).rejects.toThrow("isn't a plain file");
  });

  it("refuses a path that climbs out and writes nothing beside the folder", async () => {
    const { into, outcome } = await unpacked(
      await archive([{ name: "xx/evil.txt" }], ["xx/evil.txt", "../evil.txt"]),
    );
    await expect(outcome).rejects.toThrow("Satellite didn't install this archive");
    expect(await readdir(join(into, ".."))).toEqual(["files"]);
  });

  it("refuses the same file twice", async () => {
    const { outcome } = await unpacked(
      await archive([{ name: "a.txt" }, { name: "b.txt" }], ["b.txt", "a.txt"]),
    );
    await expect(outcome).rejects.toThrow("the same file twice");
  });

  it("refuses more than 2000 entries", async () => {
    const items = Array.from({ length: 2001 }, (_, index) => ({ name: `f${String(index)}.txt` }));
    const { outcome } = await unpacked(await archive(items));
    await expect(outcome).rejects.toThrow("more than 2000 entries");
  });

  it("refuses a file over 20 MiB and files over 100 MiB in all", async () => {
    const big = await unpacked(
      await archive([{ name: "big.bin", data: Buffer.alloc(20_971_521) }]),
    );
    await expect(big.outcome).rejects.toThrow("over 20 MiB");
    const part = Buffer.alloc(20_971_520);
    const items = Array.from({ length: 5 }, (_, index) => ({
      name: `p${String(index)}`,
      data: part,
    }));
    const many = await unpacked(await archive([...items, { name: "last", data: Buffer.alloc(1) }]));
    await expect(many.outcome).rejects.toThrow("more than 100 MiB");
  });

  it("refuses a file that isn't a zip", async () => {
    const folder = await mkdtemp(join(tmpdir(), "archive-"));
    await writeFile(join(folder, "extension.zip"), "not a zip");
    const { outcome } = await unpacked(join(folder, "extension.zip"));
    await expect(outcome).rejects.toThrow("isn't a zip file");
  });
});
