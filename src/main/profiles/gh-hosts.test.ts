import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ghSignedIn, hasGithubUser } from "./gh-hosts.ts";

describe("hasGithubUser", () => {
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
    expect(hasGithubUser(hosts)).toBe(true);
    expect(hasGithubUser(hosts.replaceAll("\n", "\r\n"))).toBe(true);
    expect(hasGithubUser('"github.com":\n  user: "octo-work"\n')).toBe(true);
  });

  it("counts no user that is missing, nested, on another host or not a GitHub login", () => {
    expect(hasGithubUser("")).toBe(false);
    expect(hasGithubUser("github.com:\n    git_protocol: https\n")).toBe(false);
    expect(hasGithubUser("github.com:\n    users:\n        user: octo-work\n")).toBe(false);
    expect(hasGithubUser("ghe.example.com:\n    user: octo-work\ngithub.com:\n    x: y\n")).toBe(
      false,
    );
    expect(hasGithubUser("github.com:\n    user:\n")).toBe(false);
    expect(hasGithubUser("github.com:\n    user: not a login\n")).toBe(false);
    expect(hasGithubUser("user: octo-work\n")).toBe(false);
  });
});

describe("ghSignedIn", () => {
  it("reads hosts.yml in the folder, and a missing one is signed out", async () => {
    const folder = await mkdtemp(join(tmpdir(), "satellite-gh-"));
    expect(await ghSignedIn(folder)).toBe(false);
    await writeFile(join(folder, "hosts.yml"), "github.com:\n    user: octo-work\n");
    expect(await ghSignedIn(folder)).toBe(true);
  });
});
