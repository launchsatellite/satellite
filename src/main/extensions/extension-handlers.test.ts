import { chmod, mkdir, mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { describe, expect, it, vi } from "vitest";
import { ZipFile } from "yazl";
import { runTool } from "../platform/tools.ts";
import { createExtensions } from "./extension-handlers.ts";

vi.mock("../platform/tools.ts", () => ({ runTool: vi.fn() }));
vi.mock("../platform/user-environment.ts", () => ({
  userEnvironment: () => Promise.resolve({ PATH: process.env["PATH"] ?? "" }),
}));
vi.mock("electron", () => ({ shell: {} }));

const id = "acme.notes";
const repository = "acme/notes-extension";
const page = { id: 1, emit: () => undefined, onGone: () => undefined };

async function releaseZip(version: string): Promise<Buffer> {
  const zip = new ZipFile();
  const manifest = {
    apiVersion: 1,
    id,
    name: "Notes",
    version,
    description: "Notes with a helper.",
    views: [{ id: "note", title: "Notes", in: "rail", page: "note.html" }],
    helper: { command: "node", args: ["helper.mjs"] },
  };
  zip.addBuffer(Buffer.from(JSON.stringify(manifest)), "satellite-extension.json");
  zip.addBuffer(Buffer.from("<p>Notes</p>"), "note.html");
  zip.end();
  return buffer(zip.outputStream);
}

function serveRelease(latest: () => string): void {
  vi.mocked(runTool).mockImplementation(async (_tool, args) => {
    if (args[1] === "view") {
      return { exitCode: 0, stdout: JSON.stringify({ tagName: latest() }), stderr: "" };
    }
    if (args[1] === "download") {
      const folder = args[args.indexOf("-D") + 1] ?? "";
      await mkdir(folder, { recursive: true });
      await writeFile(
        join(folder, "extension.zip"),
        await releaseZip((args[2] ?? "").replace("v", "")),
      );
    }
    return { exitCode: 0, stdout: "", stderr: "" };
  });
}

describe("updating an extension", () => {
  it.skipIf(process.platform === "win32")(
    "answers the update and asks for its helper when the old version can't be deleted, and deletes it with the next one",
    async () => {
      const home = await mkdtemp(join(tmpdir(), "extension-update-"));
      let latest = "v1.0.0";
      serveRelease(() => latest);
      const { handlers } = createExtensions({
        home,
        store: { list: () => Promise.resolve([]) },
        watch: { watchFiles: () => undefined },
        chooseFolder: () => Promise.resolve(undefined),
        trash: () => Promise.resolve(),
        window: () => undefined,
        profiles: { profileOf: () => Promise.resolve(undefined) },
        confirm: () => Promise.resolve(true),
      });
      await handlers["extensions.add-github"]({ repository, tag: latest }, page);
      await handlers["extensions.set-on"]({ id, on: true }, page);
      await mkdir(join(home, "extensions", id, "data"));
      const old = join(home, "extensions", id, "1.0.0");
      await chmod(old, 0o500);

      latest = "v2.0.0";
      const updated = await handlers["extensions.update"]({ id }, page);
      expect(updated).toMatchObject({ asks: id, extensions: [{ id, version: "2.0.0" }] });

      await expect(
        handlers["extensions.add-github"]({ repository, tag: "v1.0.0" }, page),
      ).rejects.toThrow("so it installed nothing");

      await chmod(old, 0o700);
      await handlers["extensions.add-github"]({ repository, tag: "v3.0.0" }, page);
      expect((await readdir(join(home, "extensions", id))).sort()).toEqual(["3.0.0", "data"]);
    },
  );
});
