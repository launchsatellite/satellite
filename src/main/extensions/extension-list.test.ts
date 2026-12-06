import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createExtensionList,
  installedFolder,
  moved,
  trashInstalled,
  withEntry,
  type ExtensionEntry,
} from "./extension-list.ts";

const folderPath = join(tmpdir(), "issues");
const folder: ExtensionEntry = {
  id: "acme.issues",
  source: { kind: "folder", path: folderPath },
  version: "1.0.0",
  on: false,
  approved: null,
};
const github: ExtensionEntry = {
  id: "acme.board",
  source: { kind: "github", repository: "acme/board", tag: "v2.0.0", sha256: "a".repeat(64) },
  version: "2.0.0",
  on: true,
  approved: null,
};

describe("extension list", () => {
  it("writes version 2 and reads the same entries back in order", async () => {
    const home = await mkdtemp(join(tmpdir(), "extension-list-"));
    const list = createExtensionList(home);
    await list.change(() => [folder, github]);
    await list.flush();
    const saved: unknown = JSON.parse(await readFile(join(home, "extensions.json"), "utf8"));
    expect(saved).toMatchObject({ version: 2, extensions: [{ id: "acme.issues" }, {}] });
    expect(await createExtensionList(home).entries()).toEqual([folder, github]);
  });

  it("leaves a file from a newer Satellite untouched and refuses changes", async () => {
    const home = await mkdtemp(join(tmpdir(), "extension-list-"));
    const text = JSON.stringify({ version: 3, extensions: [] });
    await writeFile(join(home, "extensions.json"), text);
    const list = createExtensionList(home);
    expect(await list.entries()).toEqual([]);
    expect(await list.notice()).toContain("newer Satellite");
    await expect(list.change(() => [folder])).rejects.toThrow("newer Satellite");
    expect(await readFile(join(home, "extensions.json"), "utf8")).toBe(text);
  });

  it("reads a version 1 file with every helper approval cleared", async () => {
    const home = await mkdtemp(join(tmpdir(), "extension-list-"));
    const older = { ...github, approved: ["node", "helper.js"] };
    await writeFile(
      join(home, "extensions.json"),
      JSON.stringify({ version: 1, extensions: [folder, older] }),
    );
    expect(await createExtensionList(home).entries()).toEqual([folder, github]);
  });

  it("sets aside a file with a version folder that climbs out", async () => {
    const home = await mkdtemp(join(tmpdir(), "extension-list-"));
    const hostile = { ...github, version: "../../x" };
    await writeFile(
      join(home, "extensions.json"),
      JSON.stringify({ version: 1, extensions: [hostile] }),
    );
    expect(await createExtensionList(home).entries()).toEqual([]);
  });
});

describe("withEntry", () => {
  it("refuses an id another source installed first and replaces its own", () => {
    const other = { ...folder, source: { kind: "folder" as const, path: join(tmpdir(), "x") } };
    expect(() => withEntry([folder], other)).toThrow("already uses the id acme.issues");
    expect(withEntry([folder], { ...folder, on: true })).toEqual([{ ...folder, on: true }]);
  });
});

describe("moved", () => {
  it("moves one place and stays put at either end", () => {
    expect(moved([folder, github], "acme.board", -1)).toEqual([github, folder]);
    expect(moved([folder, github], "acme.issues", -1)).toEqual([folder, github]);
    expect(moved([folder, github], "acme.board", 1)).toEqual([folder, github]);
  });
});

describe("trashInstalled", () => {
  it("moves the extension's own folder to the Trash and never a folder install's folder", async () => {
    const home = await mkdtemp(join(tmpdir(), "extension-list-"));
    const trashed: string[] = [];
    const trash = (path: string) => {
      trashed.push(path);
      return Promise.resolve();
    };
    await trashInstalled(home, "acme.issues", trash);
    expect(trashed).toEqual([]);
    await mkdir(join(home, "extensions", "acme.issues", "data"), { recursive: true });
    await trashInstalled(home, "acme.issues", trash);
    expect(trashed).toEqual([join(home, "extensions", "acme.issues")]);
  });

  it("reports a Trash that failed, so the entry stays", async () => {
    const home = await mkdtemp(join(tmpdir(), "extension-list-"));
    await mkdir(join(home, "extensions", "acme.issues"), { recursive: true });
    await expect(
      trashInstalled(home, "acme.issues", () => Promise.reject(new Error("no trash"))),
    ).rejects.toMatchObject({ code: "failed" });
  });
});

describe("installedFolder", () => {
  it("serves a folder install from its own folder and a release from its version folder", () => {
    expect(installedFolder("/h", folder)).toBe(folderPath);
    expect(installedFolder("/h", github)).toBe(join("/h", "extensions", "acme.board", "2.0.0"));
  });
});
