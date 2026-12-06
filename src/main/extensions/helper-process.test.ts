import { chmod, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { emptyOverlay } from "../profiles/profile-environment.ts";
import { createHelpers, type HelperEvent } from "./helper-process.ts";

const windows = process.platform === "win32";
const context = { project: null, workspace: null };
const echo = `
const { appendFileSync } = require("node:fs");
const { join } = require("node:path");
appendFileSync(join(process.env.SATELLITE_EXTENSION_DATA, "starts"), "x");
if (process.argv[2] === "crash") process.exit(3);
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => process.stdout.write(chunk));
process.stdin.on("end", () => process.exit(0));
`;

async function standIn(): Promise<{ folder: string; data: string }> {
  const folder = await mkdtemp(join(tmpdir(), "helper-process-"));
  await writeFile(join(folder, "helper"), `#!${process.execPath}\n${echo}`);
  await chmod(join(folder, "helper"), 0o755);
  return { folder, data: join(folder, "data") };
}

function collect(): { events: HelperEvent[]; emit: (event: HelperEvent) => void } {
  const events: HelperEvent[] = [];
  return { events, emit: (event) => events.push(event) };
}

describe("createHelpers", () => {
  it.skipIf(windows)("sends the context first, echoes messages both ways and stops", async () => {
    const { folder, data } = await standIn();
    const { events, emit } = collect();
    const helpers = createHelpers({ overlayOf: () => Promise.resolve(emptyOverlay), emit });
    await helpers.run(new Map([["acme.echo", { folder, command: ["./helper"], data }]]), context);
    helpers.send("acme.echo", JSON.stringify({ ping: 1 }));
    await vi.waitFor(() => {
      expect(events).toHaveLength(2);
    });
    expect(
      events.map((event): unknown => (event.kind === "message" ? JSON.parse(event.text) : null)),
    ).toEqual([
      { kind: "context", context },
      { kind: "message", message: { ping: 1 } },
    ]);
    await helpers.stopAll();
    expect(() => {
      helpers.send("acme.echo", "1");
    }).toThrow("isn't running");
  });

  it.skipIf(windows)(
    "restarts after a crash three times a minute, then tells the views",
    async () => {
      const { folder, data } = await standIn();
      const { events, emit } = collect();
      const helpers = createHelpers({ overlayOf: () => Promise.resolve(emptyOverlay), emit });
      const launch = { folder, command: ["./helper", "crash"], data };
      await helpers.run(new Map([["acme.echo", launch]]), context);
      await vi.waitFor(
        () => {
          expect(events).toEqual([{ id: "acme.echo", kind: "exit" }]);
        },
        { timeout: 10_000 },
      );
      expect(await readFile(join(data, "starts"), "utf8")).toBe("xxxx");
      await helpers.stopAll();
    },
  );
});
