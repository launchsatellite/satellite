import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runTool } from "../platform/tools.ts";
import { emptyOverlay } from "./profile-environment.ts";
import { githubUser, githubUserIn, proveGithub } from "./gh-hosts.ts";

vi.mock(import("../platform/tools.ts"), async (original) => ({
  ...(await original()),
  runTool: vi.fn(),
}));

afterEach(() => {
  vi.mocked(runTool).mockReset();
});

async function ghFolder(hosts?: string): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "satellite-gh-"));
  if (hosts !== undefined) await writeFile(join(folder, "hosts.yml"), hosts);
  return folder;
}

describe("githubUserIn", () => {
  it("finds the user gh writes for github.com", () => {
    const hosts = [
      "github.com:",
      "    users:",
      "        octo-work:",
      "            oauth_token: not-a-token",
      "    git_protocol: https",
      "    user: octo-work",
      "",
    ].join("\n");
    expect(githubUserIn(hosts)).toBe("octo-work");
    expect(githubUserIn(hosts.replaceAll("\n", "\r\n"))).toBe("octo-work");
    expect(githubUserIn('"github.com":\n  user: "octo-work"\n')).toBe("octo-work");
  });

  it("finds no user that is missing, nested, on another host or not a GitHub login", () => {
    expect(githubUserIn("")).toBeUndefined();
    expect(githubUserIn("github.com:\n    git_protocol: https\n")).toBeUndefined();
    expect(githubUserIn("github.com:\n    users:\n        user: octo-work\n")).toBeUndefined();
    expect(
      githubUserIn("ghe.example.com:\n    user: octo-work\ngithub.com:\n    x: y\n"),
    ).toBeUndefined();
    expect(githubUserIn("github.com:\n    user:\n")).toBeUndefined();
    expect(githubUserIn("github.com:\n    user: not a login\n")).toBeUndefined();
    expect(githubUserIn("user: octo-work\n")).toBeUndefined();
  });

  it("reads hosts.yml in the folder, and a missing one names no one", async () => {
    expect(await githubUser(await ghFolder())).toBeUndefined();
    expect(await githubUser(await ghFolder("github.com:\n    user: octo-work\n"))).toBe(
      "octo-work",
    );
  });
});

describe("proveGithub", () => {
  const answer = (exitCode: number, stdout: string) => {
    vi.mocked(runTool).mockResolvedValue({ exitCode, stdout, stderr: "" });
  };

  it("proves the account only when gh answers the user the folder names", async () => {
    const folder = await ghFolder("github.com:\n    user: octo-work\n");
    answer(0, "octo-work\n");
    expect(await proveGithub(emptyOverlay, folder)).toBe("octo-work");
    expect(runTool).toHaveBeenCalledWith(
      "gh",
      ["api", "user", "--jq", ".login"],
      expect.objectContaining({ overlay: emptyOverlay }),
    );
  });

  it("proves nothing when gh answers your setup's account, fails or the folder names no one", async () => {
    const folder = await ghFolder("github.com:\n    user: octo-work\n");
    answer(0, "octo-home\n");
    expect(await proveGithub(emptyOverlay, folder)).toBeUndefined();
    answer(1, "");
    expect(await proveGithub(emptyOverlay, folder)).toBeUndefined();
    answer(0, "not a login");
    expect(await proveGithub(emptyOverlay, folder)).toBeUndefined();
    vi.mocked(runTool).mockRejectedValue(new Error("timed out"));
    expect(await proveGithub(emptyOverlay, folder)).toBeUndefined();
    answer(0, "octo-work\n");
    expect(await proveGithub(emptyOverlay, await ghFolder())).toBeUndefined();
  });
});
