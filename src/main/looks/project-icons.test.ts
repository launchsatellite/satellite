import { mkdir, mkdtemp, open, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { gif, jpeg, png } from "../files/image.test-fixture.ts";
import { cutIcon, iconRefusals, middleSquare, type IconCut } from "./project-icons.ts";

async function folder(): Promise<string> {
  return realpath(await mkdtemp(join(tmpdir(), "satellite icons ")));
}

async function written(name: string, bytes: Uint8Array | string): Promise<string> {
  const path = join(await folder(), name);
  await writeFile(path, bytes);
  return path;
}

describe("middleSquare", () => {
  it("takes the middle of a wide, a tall and a square image", () => {
    expect(middleSquare(300, 100)).toEqual({ x: 100, y: 0, width: 100, height: 100 });
    expect(middleSquare(64, 101)).toEqual({ x: 0, y: 18, width: 64, height: 64 });
    expect(middleSquare(128, 128)).toEqual({ x: 0, y: 0, width: 128, height: 128 });
    expect(middleSquare(5, 2)).toEqual({ x: 1, y: 0, width: 2, height: 2 });
  });
});

describe("cutIcon", () => {
  const cut = () => vi.fn<IconCut>(() => Buffer.from("icon"));

  it("hands a PNG and a JPEG to the cut and answers its PNG", async () => {
    for (const [name, bytes] of [
      ["logo.png", png(640, 480)],
      ["logo.jpg", jpeg(48, 32)],
    ] as const) {
      const cutter = cut();
      const icon = await cutIcon(await written(name, bytes), cutter);
      expect(icon).toEqual({ kind: "icon", png: Buffer.from("icon") });
      expect(cutter).toHaveBeenCalledOnce();
    }
  });

  it("refuses a text file named .png, a GIF and an empty file without decoding them", async () => {
    for (const [name, bytes] of [
      ["notes.png", "# Not an image\n"],
      ["moving.png", gif(16, 16)],
      ["empty.png", ""],
    ] as const) {
      const cutter = cut();
      const icon = await cutIcon(await written(name, bytes), cutter);
      expect(icon).toEqual({ kind: "refused", sentence: iconRefusals.notImage });
      expect(cutter).not.toHaveBeenCalled();
    }
  });

  it("refuses an image the decoder can't read", async () => {
    const icon = await cutIcon(await written("broken.png", png(16, 16)), () => undefined);
    expect(icon).toEqual({ kind: "refused", sentence: iconRefusals.notImage });
  });

  it("refuses a file over 20 MB before reading it", async () => {
    const path = join(await folder(), "huge.png");
    const handle = await open(path, "w");
    await handle.write(png(16, 16));
    await handle.truncate(20 * 1024 * 1024 + 1);
    await handle.close();
    const cutter = cut();
    expect(await cutIcon(path, cutter)).toEqual({
      kind: "refused",
      sentence: iconRefusals.tooLarge,
    });
    expect(cutter).not.toHaveBeenCalled();
  });

  it("refuses an image over 50 megapixels before decoding it", async () => {
    const cutter = cut();
    const icon = await cutIcon(await written("wide.png", png(10_000, 5_001)), cutter);
    expect(icon).toEqual({ kind: "refused", sentence: iconRefusals.tooManyPixels });
    expect(cutter).not.toHaveBeenCalled();
  });

  it("refuses a folder and a file that is gone", async () => {
    const root = await folder();
    await mkdir(join(root, "icons.png"));
    expect(await cutIcon(join(root, "icons.png"), cut())).toEqual({
      kind: "refused",
      sentence: iconRefusals.unreadable,
    });
    expect(await cutIcon(join(root, "gone.png"), cut())).toEqual({
      kind: "refused",
      sentence: iconRefusals.unreadable,
    });
  });
});
