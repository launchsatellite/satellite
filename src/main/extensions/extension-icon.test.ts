import { mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readIcon } from "./extension-icon.ts";

function png(width: number, height: number): Buffer {
  const header = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header);
  header.writeUInt32BE(13, 8);
  header.write("IHDR", 12, "latin1");
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  return header;
}

const shrink = () => Buffer.from("small");

async function folderWith(files: Record<string, Buffer>): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "extension-icon-"));
  for (const [name, bytes] of Object.entries(files)) await writeFile(join(folder, name), bytes);
  return folder;
}

describe("readIcon", () => {
  it("shrinks a square png inside the folder", async () => {
    const folder = await folderWith({ "icon.png": png(256, 256) });
    expect(await readIcon(folder, "icon.png", shrink)).toBe(
      Buffer.from("small").toString("base64"),
    );
  });

  it("falls back for a missing, non-square, tiny, huge or non-png file", async () => {
    const folder = await folderWith({
      "wide.png": png(256, 128),
      "tiny.png": png(16, 16),
      "huge.png": png(4096, 4096),
      "fake.png": Buffer.from("<svg onload=alert(1)>"),
      "heavy.png": Buffer.concat([png(256, 256), Buffer.alloc(300_000)]),
    });
    for (const name of [
      "missing.png",
      "wide.png",
      "tiny.png",
      "huge.png",
      "fake.png",
      "heavy.png",
    ]) {
      expect(await readIcon(folder, name, shrink), name).toBeNull();
    }
  });

  it.skipIf(process.platform === "win32")("never follows a link out of the folder", async () => {
    const outside = await folderWith({ "icon.png": png(256, 256) });
    const folder = await folderWith({});
    await symlink(join(outside, "icon.png"), join(folder, "icon.png"));
    expect(await readIcon(folder, "icon.png", shrink)).toBeNull();
  });

  it("falls back when the image doesn't decode", async () => {
    const folder = await folderWith({ "icon.png": png(256, 256) });
    expect(await readIcon(folder, "icon.png", () => undefined)).toBeNull();
  });
});
