import { chmod, mkdir, mkdtemp, realpath, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readManifest } from "../../shared/extensions/manifest.ts";
import { declaredHelper, resolveHelper } from "./helper-command.ts";

const windows = process.platform === "win32";

async function folderWithProgram(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "helper-command-"));
  await mkdir(join(folder, "bin"));
  await writeFile(join(folder, "bin", "helper"), "#!/bin/sh\n");
  await chmod(join(folder, "bin", "helper"), 0o755);
  return folder;
}

describe("declaredHelper", () => {
  it("takes the running system's own command, and none when it names other systems only", () => {
    const read = readManifest({
      apiVersion: 1,
      id: "acme.issues",
      name: "Issues",
      version: "1.0.0",
      description: "",
      views: [{ id: "list", title: "Issues", in: "rail", page: "index.html" }],
      helper: {
        darwin: { command: "./mac-helper", args: ["--mac"] },
        linux: { command: "node", args: ["helper.js"] },
      },
    });
    if (!read.ok) throw new Error(read.problem);
    expect(declaredHelper(read.manifest, "linux")).toEqual(["node", "helper.js"]);
    expect(declaredHelper(read.manifest, "win32")).toBeUndefined();
  });
});

describe("resolveHelper", () => {
  it.skipIf(windows)("runs a program inside the folder by its real path", async () => {
    const folder = await folderWithProgram();
    expect(await resolveHelper(folder, ["bin/helper", "--serve"])).toEqual({
      ok: true,
      file: join(await realpath(folder), "bin", "helper"),
      args: ["--serve"],
    });
  });

  it.skipIf(windows)(
    "refuses a shell or a wrapper by name, and a link that leaves the folder for one",
    async () => {
      const folder = await folderWithProgram();
      await symlink("/bin/sh", join(folder, "bin", "run"));
      const commands = [["sh", "-c", "id"], ["bash", "helper.sh"], ["env", "node"], ["bin/run"]];
      for (const command of commands) {
        expect(await resolveHelper(folder, command)).toMatchObject({ ok: false });
      }
    },
  );

  it.skipIf(windows)(
    "refuses a path that climbs out, a full path and a program that isn't runnable",
    async () => {
      const folder = await folderWithProgram();
      await writeFile(join(folder, "bin", "plain"), "text");
      const commands = ["../helper", "bin/../../helper", "/bin/ls", "bin/plain", "bin/missing"];
      for (const command of commands) {
        expect(await resolveHelper(folder, [command])).toMatchObject({ ok: false });
      }
      expect(await resolveHelper(folder, ["bin/plain"])).toEqual({
        ok: false,
        problem:
          "The program this helper runs isn't marked as executable, so it can't start. Its author fixes that in the files.",
      });
    },
  );
});
