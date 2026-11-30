import { describe, expect, it } from "vitest";
import { shellCandidates } from "./user-shell.ts";

function files(...options: Parameters<typeof shellCandidates>): string[] {
  return shellCandidates(...options).map(({ file }) => file);
}

describe("shellCandidates", () => {
  it("takes the user's shell, then the account's, then sh, as a login shell only on macOS", () => {
    expect(shellCandidates("darwin", { SHELL: "/opt/fish" }, "/bin/zsh")).toEqual([
      { file: "/opt/fish", args: ["-l"] },
      { file: "/bin/zsh", args: ["-l"] },
      { file: "/bin/sh", args: ["-l"] },
    ]);
    expect(shellCandidates("linux", {}, "/bin/bash")).toEqual([
      { file: "/bin/bash", args: [] },
      { file: "/bin/sh", args: [] },
    ]);
  });

  it("never takes a relative path or a shell that refuses logins", () => {
    expect(files("linux", { SHELL: "bin/zsh" }, "/usr/sbin/nologin")).toEqual(["/bin/sh"]);
    expect(files("darwin", { SHELL: "" }, "/usr/bin/false")).toEqual(["/bin/sh"]);
    expect(files("linux", {}, null)).toEqual(["/bin/sh"]);
  });

  it("takes PowerShell only from its fixed folders, never from PATH or SHELL", () => {
    const env = {
      PATH: "C:\\planted",
      SHELL: "C:\\planted\\sh.exe",
      ProgramFiles: "D:\\Programs",
      SystemRoot: "D:\\Windows",
    };
    expect(shellCandidates("win32", env, null)).toEqual([
      { file: "D:\\Programs\\PowerShell\\7\\pwsh.exe", args: ["-NoLogo"] },
      {
        file: "D:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
        args: ["-NoLogo"],
      },
    ]);
    expect(files("win32", { ProgramFiles: "planted" }, null)).toEqual([
      "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
    ]);
  });
});
