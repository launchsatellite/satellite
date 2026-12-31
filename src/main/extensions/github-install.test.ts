import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { describe, expect, it } from "vitest";
import { ZipFile } from "yazl";
import { fetchRelease, type RunGh } from "./github-install.ts";

const repository = "acme/notes-extension";

async function releaseZip(): Promise<Buffer> {
  const zip = new ZipFile();
  zip.addBuffer(Buffer.from('{"id":"acme.notes"}'), "satellite-extension.json");
  zip.end();
  return buffer(zip.outputStream);
}

function stubbedGh(zip: Buffer, attested: boolean) {
  const calls: string[][] = [];
  const run: RunGh = async (args) => {
    calls.push([...args]);
    const ok = { exitCode: 0, stdout: "", stderr: "" };
    if (args[1] === "view") return { ...ok, stdout: '{"tagName":"v1.2.0"}' };
    if (args[1] === "download") {
      const folder = args[args.indexOf("-D") + 1] ?? "";
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, "extension.zip"), zip);
      return ok;
    }
    return attested ? ok : { ...ok, exitCode: 1 };
  };
  return { run, calls };
}

describe("fetchRelease", () => {
  it("downloads, verifies the attestation on the release's tag and pins the archive", async () => {
    const home = await mkdtemp(join(tmpdir(), "github-install-"));
    const zip = await releaseZip();
    const { run, calls } = stubbedGh(zip, true);
    const fetched = await fetchRelease(home, repository, null, run);
    expect(fetched.tag).toBe("v1.2.0");
    expect(fetched.sha256).toBe(createHash("sha256").update(zip).digest("hex"));
    expect(await readFile(join(fetched.folder, "satellite-extension.json"), "utf8")).toContain(
      "acme.notes",
    );
    const [view, download, verify] = calls;
    expect(view).toEqual(["release", "view", "-R", repository, "--json", "tagName"]);
    expect(download?.slice(0, 7)).toEqual([
      "release",
      "download",
      "v1.2.0",
      "-R",
      repository,
      "-p",
      "extension.zip",
    ]);
    expect(verify?.slice(0, 2)).toEqual(["attestation", "verify"]);
    expect(verify?.slice(3)).toEqual([
      "-R",
      repository,
      "--signer-repo",
      repository,
      "--source-ref",
      "refs/tags/v1.2.0",
      "--deny-self-hosted-runners",
    ]);
    await fetched.done();
    expect(await readdir(join(home, "extensions"))).toEqual([]);
  });

  it("refuses an archive without a valid attestation and leaves nothing behind", async () => {
    const home = await mkdtemp(join(tmpdir(), "github-install-"));
    const { run, calls } = stubbedGh(await releaseZip(), false);
    await expect(fetchRelease(home, repository, "v1.0.0", run)).rejects.toThrow("isn't attested");
    expect(calls.map((call) => call[1])).toEqual(["download", "verify"]);
    expect(await readdir(join(home, "extensions"))).toEqual([]);
  });

  it("clears the download a crash left, and nothing else", async () => {
    const home = await mkdtemp(join(tmpdir(), "github-install-"));
    const outside = await mkdtemp(join(tmpdir(), "github-install-outside-"));
    const extensions = join(home, "extensions");
    await mkdir(join(extensions, ".incoming-old1", "files"), { recursive: true });
    await writeFile(join(extensions, ".incoming-old1", "files", "main.js"), "left");
    await mkdir(join(extensions, "acme.notes", ".incoming-kept"), { recursive: true });
    await writeFile(join(outside, "mine"), "mine");
    await symlink(outside, join(extensions, ".incoming-link"), "junction");
    const { run } = stubbedGh(await releaseZip(), true);
    const fetched = await fetchRelease(home, repository, null, run);
    await fetched.done();
    expect((await readdir(extensions)).sort()).toEqual([".incoming-link", "acme.notes"]);
    expect(await readdir(join(extensions, "acme.notes"))).toEqual([".incoming-kept"]);
    expect(await readFile(join(outside, "mine"), "utf8")).toBe("mine");
  });

  it("says gh is missing when it can't run", async () => {
    const home = await mkdtemp(join(tmpdir(), "github-install-"));
    const missing: RunGh = () => Promise.resolve(undefined);
    await expect(fetchRelease(home, repository, null, missing)).rejects.toMatchObject({
      code: "tool-missing",
    });
  });

  it("refuses a tag gh answers that could pass as an option", async () => {
    const home = await mkdtemp(join(tmpdir(), "github-install-"));
    const run: RunGh = () =>
      Promise.resolve({ exitCode: 0, stdout: '{"tagName":"-p"}', stderr: "" });
    await expect(fetchRelease(home, repository, null, run)).rejects.toThrow(
      "couldn't find a release",
    );
  });
});
