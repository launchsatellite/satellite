import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  isDevicePath,
  isFullyQualified,
  isInsidePath,
  isNetworkPath,
  resolveInside,
  samePath,
  spelledPath,
} from "./paths.ts";

const isWindows = process.platform === "win32";

let base = "";
let root = "";

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "satellite-paths-"));
  root = join(base, "root");
  const outside = join(base, "outside");
  await mkdir(join(root, "space folder"), { recursive: true });
  await mkdir(outside);
  await writeFile(join(root, "a.txt"), "a");
  await writeFile(join(root, "space folder", "zoë.txt"), "z");
  await writeFile(join(outside, "secret.txt"), "s");
  if (!isWindows) {
    await symlink(join(outside, "secret.txt"), join(root, "escape"));
    await symlink(join(root, "a.txt"), join(root, "inner"));
  }
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

describe("resolveInside", () => {
  it("refuses a path that climbs out with ..", async () => {
    expect(await resolveInside(root, "../outside/secret.txt")).toBeUndefined();
  });

  it("refuses an absolute path that climbs out of the root", async () => {
    expect(await resolveInside(root, "/../outside/secret.txt")).toBeUndefined();
  });

  it("anchors an absolute path at the root", async () => {
    expect(await resolveInside(root, "/a.txt")).toBe(await realpath(join(root, "a.txt")));
  });

  it.skipIf(isWindows)("refuses a symlink that points outside the root", async () => {
    expect(await resolveInside(root, "escape")).toBeUndefined();
  });

  it.skipIf(isWindows)("allows a symlink that stays inside", async () => {
    expect(await resolveInside(root, "inner")).toBe(await realpath(join(root, "a.txt")));
  });

  it("refuses the root's own parent", async () => {
    expect(await resolveInside(root, "..")).toBeUndefined();
  });

  it("returns undefined for a missing file", async () => {
    expect(await resolveInside(root, "missing.txt")).toBeUndefined();
  });

  it("resolves names with spaces and unicode", async () => {
    expect(await resolveInside(root, "space folder/zoë.txt")).toBe(
      await realpath(join(root, "space folder", "zoë.txt")),
    );
  });
});

describe("spelledPath", () => {
  it("tells apart paths that differ by more than a drive letter or a form of one name", () => {
    expect(spelledPath("c:/work/Repo", "win32")).toBe(spelledPath("C:\\work\\Repo", "win32"));
    expect(spelledPath("C:/work/repo", "win32")).not.toBe(spelledPath("C:/WORK/repo", "win32"));
    expect(spelledPath("/cafe\u0301", "darwin")).toBe(spelledPath("/caf\u00e9", "darwin"));
    expect(spelledPath("/cafe\u0301", "linux")).not.toBe(spelledPath("/caf\u00e9", "linux"));
    expect(spelledPath("/vol/WS", "darwin")).not.toBe(spelledPath("/vol/ws", "darwin"));
  });
});

describe("samePath", () => {
  it("treats two spellings of one folder as the same", () => {
    expect(samePath("/srv/repo", "/srv/repo/", "linux")).toBe(true);
    expect(samePath("/srv/repo", "/srv/./tools/../repo", "linux")).toBe(true);
    expect(samePath("/srv/Repo", "/srv/repo", "linux")).toBe(false);
    expect(samePath("/Users/<name>/Repo", "/users/<name>/repo/", "darwin")).toBe(true);
    expect(samePath("/Users/<name>/repo", "/Users/<name>/repo2", "darwin")).toBe(false);
    expect(samePath("/Users/<name>/cafe\u0301", "/Users/<name>/caf\u00e9", "darwin")).toBe(true);
    expect(samePath("/srv/cafe\u0301", "/srv/caf\u00e9", "linux")).toBe(false);
    expect(samePath("C:\\Users\\<name>\\Repo", "c:/users/<name>/repo/", "win32")).toBe(true);
    expect(samePath("C:\\Users\\<name>\\repo", "D:\\Users\\<name>\\repo", "win32")).toBe(false);
  });

  it("counts a Windows path as fully qualified only with a drive or a share", () => {
    expect(isFullyQualified("C:\\repo", "win32")).toBe(true);
    expect(isFullyQualified("\\\\server\\share\\repo", "win32")).toBe(true);
    expect(isFullyQualified("\\repo", "win32")).toBe(false);
    expect(isFullyQualified("C:repo", "win32")).toBe(false);
    expect(isFullyQualified("/repo", "linux")).toBe(true);
  });

  it("refuses Windows device paths and names network paths", () => {
    expect(isFullyQualified("\\\\?\\C:\\repo", "win32")).toBe(false);
    expect(isFullyQualified("\\\\.\\PIPE\\x", "win32")).toBe(false);
    expect(isFullyQualified("//?/C:/repo", "win32")).toBe(false);
    expect(isNetworkPath("\\\\server\\share\\repo", "win32")).toBe(true);
    expect(isNetworkPath("C:\\repo", "win32")).toBe(false);
    expect(isNetworkPath("//server/share", "linux")).toBe(false);
    expect(isDevicePath("\\\\?\\C:\\repo", "win32")).toBe(true);
    expect(isDevicePath("\\\\server\\share", "win32")).toBe(false);
    expect(isDevicePath("//?/C:/repo", "linux")).toBe(false);
  });

  it("finds a folder inside another with the case folding of samePath", () => {
    expect(isInsidePath("/Users/<name>/.satellite", "/USERS/<name>/.Satellite/app", "darwin")).toBe(
      true,
    );
    expect(isInsidePath("/srv/home", "/srv/Home/app", "linux")).toBe(false);
    expect(isInsidePath("C:\\Home", "c:/home/app", "win32")).toBe(true);
    expect(isInsidePath("/srv/home", "/srv/home-2", "linux")).toBe(false);
    expect(isInsidePath("/srv/home", "/srv/home", "linux")).toBe(true);
  });
});

describe("Windows paths", () => {
  it("never counts a folder on another drive as inside, and names a forward-slash share as network", () => {
    expect(isInsidePath("C:\\Users\\u\\.satellite", "D:\\repo", "win32")).toBe(false);
    expect(isNetworkPath("//server/share/repo", "win32")).toBe(true);
  });
});
