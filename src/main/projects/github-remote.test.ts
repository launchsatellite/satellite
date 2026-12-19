import { describe, expect, it } from "vitest";
import { githubRepositoryOf } from "./github-remote.ts";

describe("a project's GitHub repository", () => {
  it.each([
    ["https://github.com/acme/shop.git\n", "acme/shop"],
    ["https://octocat:secret@github.com/acme/shop", "acme/shop"],
    ["git@github.com:acme/shop.site.git", "acme/shop.site"],
    ["ssh://git@ssh.github.com:443/acme/shop.git", "acme/shop"],
    ["https://github.com.example.com/acme/shop", null],
    ["https://example.com/github.com/acme/shop", null],
    ["git@gitlab.com:acme/shop.git", null],
    ["/repos/shop", null],
  ])("reads %s", (address, repository) => {
    expect(githubRepositoryOf(address)).toBe(repository);
  });
});
