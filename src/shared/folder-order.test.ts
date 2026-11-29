import { expect, it } from "vitest";
import { byFolder } from "./folder-order.ts";

it("keeps each folder's own files together, root files first and subfolders after", () => {
  expect(
    ["src/z.ts", "src/lib/a.ts", "zed.md", "src-old/b.ts", "src/a.ts", "src/lib/deep/c.ts"].sort(
      byFolder,
    ),
  ).toEqual([
    "zed.md",
    "src-old/b.ts",
    "src/a.ts",
    "src/z.ts",
    "src/lib/a.ts",
    "src/lib/deep/c.ts",
  ]);
});
