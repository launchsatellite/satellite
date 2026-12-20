import { expect, it } from "vitest";
import { viewableDiff, viewableFile } from "./copy-file.ts";

function png(width: number, height: number): string {
  const bytes = Buffer.alloc(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  bytes.writeUInt32BE(13, 8);
  bytes.write("IHDR", 12, "latin1");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes.toString("base64");
}

it("holds a copy's file to the limits a local one has", () => {
  const image = { kind: "image", type: "image/png", stamp: "1" } as const;
  const small = { ...image, data: png(40, 40) };
  expect(viewableFile(small)).toEqual(small);
  expect(viewableFile({ ...image, data: png(60_000, 60_000) }).kind).toBe("large");
  expect(viewableFile({ ...small, type: "image/gif" }).kind).toBe("binary");
  expect(viewableFile({ kind: "text", text: "\n".repeat(20_001), stamp: "1" }).kind).toBe("large");
  const long = { kind: "text", original: "", modified: "\n".repeat(20_001) } as const;
  expect(viewableDiff(long)).toEqual({ kind: "large" });
});
