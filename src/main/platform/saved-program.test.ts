import { describe, expect, it } from "vitest";
import { isShell, programProblem } from "./saved-program.ts";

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

describe("isShell", () => {
  it.each([
    ["/bin/sh", "linux"],
    ["/opt/homebrew/bin/fish", "darwin"],
    [String.raw`C:\Windows\System32\CMD.EXE`, "win32"],
    [String.raw`C:\Program Files\PowerShell\7\pwsh.exe`, "win32"],
  ] as const)("knows %s on %s", (program, platform) => {
    expect(isShell(program, platform)).toBe(true);
    expect(isShell("/usr/bin/agent", platform)).toBe(false);
  });
});
