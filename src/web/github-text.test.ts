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
      "acme/shop.git.git",
      "https://github.com/acme/shop/../../orgs/acme",
      "https://github.com/acme/shop/blob/main/..%2F",
      "orgs/acme",
      "https://github.com/orgs/acme",
      "https://github.com/Settings/profile",
      "github.com/users/octocat",
      "https://github.com/marketplace/actions",
      "https://github.com/search?q=shop",
      "ssh://git@ssh.github.com:443/acme/shop.git",
      "git@github.com:22/acme/shop.git",
    ]) {
      expect(repositoryFrom(text), text.slice(0, 60)).toBeNull();
    }
  });
});

describe("oneTimeCodeIn", () => {
  const real = "! First copy your one-time code: 4F2A-9C1E";

  it("copies the code from GitHub's whole line and nothing printed around it", () => {
    for (const text of [
      real,
      `  ${real}  `,
      `${real}\nOpen this URL\nEVIL-0001`,
      `EVIL-0001\n${real}`,
      `${real}\n${real}`,
      `Your one-time code: EVIL-0001\n${real}`,
    ]) {
      expect(oneTimeCodeIn(text), text).toBe("4F2A-9C1E");
    }
  });

  it("copies nothing when a forged line gives another code before or after GitHub's", () => {
    expect(oneTimeCodeIn(`! First copy your one-time code: EVIL-0001\n${real}`)).toBeNull();
    expect(oneTimeCodeIn(`${real}\n! First copy your one-time code: EVIL-0001`)).toBeNull();
  });

  it("joins GitHub's line when a narrow terminal ends a row with its phrase", () => {
    expect(oneTimeCodeIn("! First copy your one-time code:\n4F2A-9C1E\nOpen")).toBe("4F2A-9C1E");
    expect(oneTimeCodeIn("! First copy your one-time code:\n 4F2A-9C1E")).toBe("4F2A-9C1E");
    expect(oneTimeCodeIn("! First copy your one-time code: \n4F2A-9C1E")).toBe("4F2A-9C1E");
    expect(oneTimeCodeIn("! First copy your one-time code:\n4F2A-9C1E EVIL")).toBeNull();
    expect(oneTimeCodeIn("! First copy your one-time code:")).toBeNull();
  });

  it("copies nothing that isn't GitHub's whole line", () => {
    for (const said of ["", "4f2a-9c1e", "X4F2A-9C1E", "4F2A-9C1E-0000", "ABCD-12"]) {
      expect(oneTimeCodeIn(`! First copy your one-time code: ${said}`), said).toBeNull();
    }
    for (const text of [
      "4F2A-9C1E",
      "Your one-time code: 4F2A-9C1E",
      "! One-time code (4F2A-9C1E) copied to clipboard",
      `EVIL ${real}`,
      `${real} EVIL`,
    ]) {
      expect(oneTimeCodeIn(text), text).toBeNull();
    }
  });
});
