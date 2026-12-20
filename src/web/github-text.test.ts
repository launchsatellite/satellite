import { describe, expect, it } from "vitest";
import { oneTimeCodeIn, repositoryFrom } from "./github-text.ts";

describe("repositoryFrom", () => {
  it("reads a name and every address GitHub gives for it as one repository", () => {
    for (const text of [
      "acme/shop",
      "  acme/shop\n",
      "acme/shop.git",
      "github.com/acme/shop",
      "https://github.com/acme/shop",
      "https://www.github.com/acme/shop/",
      "https://github.com/acme/shop.git",
      "https://github.com/acme/shop/pull/3?tab=files#top",
      "git@github.com:acme/shop.git",
      "ssh://git@github.com/acme/shop.git",
      "ssh://git@ssh.github.com:443/acme/shop.git",
    ]) {
      expect(repositoryFrom(text), text).toBe("acme/shop");
    }
    expect(repositoryFrom("acme/shop.github.io")).toBe("acme/shop.github.io");
  });

  it("takes nothing that is no repository on github.com", () => {
    for (const text of [
      "",
      "acme",
      "acme/",
      "a/b;rm",
      "a/b c",
      "../x",
      "acme/..",
      "acme/.git",
      "-x/shop",
      "acme/shop/extra",
      "github.com/acme",
      "https://github.com.evil.example/acme/shop",
      "https://evil.example/github.com/acme/shop",
      "https://octocat:secret@github.com/acme/shop",
      "https://gitlab.com/acme/shop",
      "javascript:alert(1)//acme/shop",
      "acme/<img src=x>",
      "acme/sh\u202eop",
      `acme/${"x".repeat(300)}`,
      `https://github.com/acme/shop/${"x".repeat(100_000)}`,
    ]) {
      expect(repositoryFrom(text), text.slice(0, 60)).toBeNull();
    }
  });
});

describe("oneTimeCodeIn", () => {
  it("copies the code GitHub's sign-in gave and none printed around it", () => {
    const real = "! First copy your one-time code: 4F2A-9C1E";
    for (const text of [
      real,
      `${real}\nOpen this URL\nEVIL-0001`,
      `${real}\n! First copy your one-time code: EVIL-0001`,
      `EVIL-0001\n${real}`,
      `EVIL-0001 ${real} EVIL-0002`,
      "! One-time code (4F2A-9C1E) copied to clipboard",
    ]) {
      expect(oneTimeCodeIn(text), text).toBe("4F2A-9C1E");
    }
  });

  it("copies nothing that isn't a whole code on that line", () => {
    for (const said of ["", "4f2a-9c1e", "X4F2A-9C1E", "4F2A-9C1E-0000", "rm ABCD-12"]) {
      expect(oneTimeCodeIn(`Your one-time code: ${said}\nEVIL-0001`), said).toBeNull();
    }
    expect(oneTimeCodeIn("4F2A-9C1E")).toBeNull();
  });
});
