import { copyFile, mkdir, mkdtemp } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { describe, expect, it } from "vitest";
import { createReportReader } from "../sessions/status-reports.ts";
import { ptyArguments, spawnPty, windowsCommandLine } from "./pty.ts";

const title = /\p{Cc}\][^\p{Cc}]*\p{Cc}/gu;

function testEnvironment(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).flatMap(([key, value]) =>
      value === undefined ? [] : [[key, value]],
    ),
  );
}

function parsedCommandLine(line: string): string[] {
  const args: string[] = [];
  let arg: string | undefined;
  let quoted = false;
  for (let at = 0; at < line.length; at += 1) {
    let slashes = 0;
    while (line[at] === "\\") {
      slashes += 1;
      at += 1;
    }
    const char = line[at];
    if (char === '"') {
      arg = (arg ?? "") + "\\".repeat(Math.floor(slashes / 2));
      if (slashes % 2 === 1) arg += '"';
      else quoted = !quoted;
      continue;
    }
    if (slashes > 0) arg = (arg ?? "") + "\\".repeat(slashes);
    if (char === undefined) break;
    if ((char === " " || char === "\t") && !quoted) {
      if (arg !== undefined) args.push(arg);
      arg = undefined;
    } else {
      arg = (arg ?? "") + char;
    }
  }
  if (arg !== undefined) args.push(arg);
  return args;
}

describe("windowsCommandLine", () => {
  it("lets a program read back exactly the arguments it was given, shell characters included", () => {
    const args = [
      "--session-id",
      "C:\\Program Files\\",
      '"fix this"',
      'a\\"b \\\\" c',
      "one\ntwo & three | %PATH% ^ < > !x!",
      "",
      "\\\\server\\share\\",
    ];
    expect(parsedCommandLine(windowsCommandLine(args))).toEqual(args);
  });
});

describe("ptyArguments", () => {
  it("keeps no arguments a list on Windows, so node-pty quotes a program's path with spaces", () => {
    expect(ptyArguments([], "win32")).toEqual([]);
    expect(ptyArguments(["a b"], "win32")).toBe('"a b"');
    expect(ptyArguments(["a b"], "linux")).toEqual(["a b"]);
  });
});

describe("spawnPty", () => {
  it("passes a status report through the real pseudo terminal", async () => {
    const read = createReportReader();
    const script =
      'process.stdout.write("\\x1b]7501;state=blocked:app=codex:kind=question\\x1b\\\\"); setInterval(() => {}, 1000);';
    const pty = spawnPty({ file: process.execPath, args: ["-e", script] }, [], {
      cwd: tmpdir(),
      cols: 80,
      rows: 24,
      env: testEnvironment(),
    });
    let deadline: NodeJS.Timeout | undefined;
    const seen = new Promise((resolve) => {
      deadline = setTimeout(resolve, 20_000, "no report");
      pty.onExit(() => {
        resolve("ended");
      });
      pty.onData((data) => {
        const { status } = read(data);
        if (status !== undefined) resolve(status);
      });
    });
    try {
      expect(await seen).toBe("needs-you");
    } finally {
      clearTimeout(deadline);
      await pty.kill();
    }
  }, 30_000);

  it.runIf(process.platform === "win32")(
    "starts a program in a folder with spaces and no arguments, never the one its path starts like",
    async () => {
      const root = await mkdtemp(join(tmpdir(), "satellite-pty-"));
      const system = join(process.env["SystemRoot"] ?? "C:\\Windows", "System32");
      const file = join(root, "agent tool", "hostname.exe");
      await mkdir(join(root, "agent tool"));
      await copyFile(join(system, "hostname.exe"), file);
      await copyFile(join(system, "where.exe"), join(root, "agent.exe"));
      const pty = spawnPty({ file, args: [] }, [], {
        cwd: root,
        cols: 80,
        rows: 24,
        env: testEnvironment(),
      });
      let printed = "";
      let deadline: NodeJS.Timeout | undefined;
      const seen = new Promise((resolve) => {
        deadline = setTimeout(resolve, 20_000, false);
        pty.onData((data) => {
          printed += data;
          const shown = stripVTControlCharacters(printed.replace(title, "")).toLowerCase();
          if (shown.includes(hostname().toLowerCase())) resolve(true);
        });
      });
      try {
        expect(await seen, printed).toBe(true);
      } finally {
        clearTimeout(deadline);
        await pty.kill();
      }
    },
    30_000,
  );
});
