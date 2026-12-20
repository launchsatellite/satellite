import { mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { nameInCopy, programProblem, wordThatRunsRequest } from "./saved-program.ts";

describe("programProblem", () => {
  it.each([
    ["agent", "linux"],
    ["my agent.sh", "darwin"],
    ["/opt/My Tools/agent", "darwin"],
    ["agent", "win32"],
    ["agent.exe", "win32"],
    [String.raw`C:\Program Files\Agent\agent.EXE`, "win32"],
    ["C:/Tools/agent.com", "win32"],
  ] as const)("takes %s on %s", (program, platform) => {
    expect(programProblem(program, platform)).toBeUndefined();
  });

  it.each([
    ["./agent", "linux"],
    ["../agent", "darwin"],
    ["bin/agent", "linux"],
    ["~/bin/agent", "darwin"],
    ["..", "linux"],
    ["agent.cmd", "win32"],
    ["agent.BAT", "win32"],
    ["agent.ps1", "win32"],
    [String.raw`C:\Tools\agent`, "win32"],
    [String.raw`C:\Tools\agent.cmd`, "win32"],
    [String.raw`C:\Tools\agent.cmd.`, "win32"],
    [String.raw`C:\Tools\agent.bat `, "win32"],
    [String.raw`C:\Tools\agent.bat:run.exe`, "win32"],
    [String.raw`C:\Tools\..\agent.exe`, "win32"],
    [String.raw`C:agent.exe`, "win32"],
    ["agent:run.exe", "win32"],
    ["nul.exe", "win32"],
    [String.raw`\agent.exe`, "win32"],
    [String.raw`.\agent.exe`, "win32"],
    [String.raw`\\server\share\agent.exe`, "win32"],
    ["//server/share/agent.exe", "win32"],
    [String.raw`\\?\C:\Tools\agent.exe`, "win32"],
  ] as const)("refuses %s on %s", (program, platform) => {
    expect(programProblem(program, platform)).toBeTypeOf("string");
  });
});

describe("wordThatRunsRequest", () => {
  const word = "{message}";

  it.each([
    [["/bin/sh", "-c", word], "linux"],
    [["/usr/local/bin/bash-5.2", "-c", word], "darwin"],
    [["/usr/bin/env", "-S", word], "linux"],
    [["/opt/tool", "/bin/zsh", "-c", word], "darwin"],
    [["/usr/bin/busybox", "ash", "-c", word], "linux"],
    [["/usr/bin/python3.13", "-c", word], "linux"],
    [["/usr/bin/node", "--eval", word], "linux"],
    [["/usr/bin/deno", "eval", word], "linux"],
    [["/usr/bin/awk", word], "linux"],
    [["/usr/bin/original-awk", word], "linux"],
    [["/usr/bin/awk", "/x/{};BEGIN{system(ARGV[1])}", word], "darwin"],
    [[String.raw`C:\Windows\cscript.exe`, "//NoLogo", word], "win32"],
    [[String.raw`C:\Windows\py.exe`, "-m", "timeit", word], "win32"],
    [["/usr/bin/command", "eval", word], "darwin"],
    [["/usr/bin/caffeinate", "python3", "-c", word], "darwin"],
    [["/opt/uv", "run", "python", "-c", word], "linux"],
    [["/opt/uv", "run", "python", "--", word], "linux"],
    [["/usr/bin/python3", "-m", "timeit", word], "linux"],
    [["/opt/bun", "exec", word], "linux"],
    [["/usr/bin/node", "agent.js", word], "linux"],
    [["/usr/bin/python3.13t", "-c", word], "linux"],
    [["/usr/bin/python3.13d", "-c", word], "linux"],
    [["/usr/bin/python3.13-dbg", "-q", word], "linux"],
    [["/usr/bin/python3-intel64", "-q", word], "darwin"],
    [["/usr/bin/npx", "-c", word], "linux"],
    [[String.raw`C:\Tools\COMMAND.COM`, "/c", word], "win32"],
    [[String.raw`C:\Windows\System32\CMD.EXE`, "/c", word], "win32"],
    [[String.raw`C:\Tools\run.exe`, "pwsh.exe", "-Command", word], "win32"],
  ] as const)("refuses %j on %s", async (command, platform) => {
    expect(await wordThatRunsRequest(command, word, platform)).toBeDefined();
  });

  it.each([
    [["/opt/agent", "--", word], "linux"],
    [["/opt/agent", "-p", word], "darwin"],
    [["/usr/bin/node", "/opt/agent.js", "-p", word], "linux"],
    [["/opt/uv", "run", "python", "/opt/agent.py", word], "linux"],
    [["/opt/agent", "exec", word], "linux"],
    [[String.raw`C:\Tools\agent.exe`, word], "win32"],
  ] as const)("takes %j on %s", async (command, platform) => {
    expect(await wordThatRunsRequest(command, word, platform)).toBeUndefined();
  });

  it("names a saved program as a cloud copy finds it", () => {
    expect(nameInCopy("/opt/tools/aider", "darwin")).toBe("aider");
    expect(nameInCopy("C:\\Tools\\Aider.exe", "win32")).toBe("Aider");
  });

  it.skipIf(process.platform === "win32")("follows a link to a shell", async () => {
    const folder = await mkdtemp(join(tmpdir(), "satellite-program-"));
    const shell = join(folder, "bash");
    const agent = join(folder, "agent");
    await writeFile(shell, "");
    await symlink(shell, agent);
    expect(await wordThatRunsRequest([agent, word], word)).toBe(agent);
  });
});
