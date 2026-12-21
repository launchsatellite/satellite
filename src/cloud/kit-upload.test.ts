import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { packKit, uploadKit } from "./kit-upload.ts";

const command = z.array(z.string());

describe("putting Satellite's script into a copy", () => {
  it("replaces the script, or keeps one put there meanwhile when only filling a gap", async () => {
    const folder = mkdtempSync(join(tmpdir(), "satellite-kit-upload-"));
    const placed = join(folder, "kit.mjs");
    const client = {
      execute: (_session: string, { args }: { args: readonly string[] }) => {
        const [flag = "", script = "", , how = "", ...parts] = command.parse(args);
        execFileSync(process.execPath, [flag, script, placed, how, ...parts]);
        return Promise.resolve({ exitCode: 0, stdout: "", stderr: "" });
      },
    };
    await uploadKit(client, "ses_1", packKit(Buffer.from("first")), "if-missing");
    expect(readFileSync(placed, "utf8")).toBe("first");
    writeFileSync(placed, "theirs");
    await uploadKit(client, "ses_1", packKit(Buffer.from("mine")), "if-missing");
    expect(readFileSync(placed, "utf8")).toBe("theirs");
    await uploadKit(client, "ses_1", packKit(Buffer.from("newer")));
    expect(readFileSync(placed, "utf8")).toBe("newer");
  });
});
