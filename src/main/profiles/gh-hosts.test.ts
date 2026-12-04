import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { exitOfTool, runTool } from "../platform/tools.ts";
import { emptyOverlay } from "./profile-environment.ts";
import {
  githubUser,
  githubUserIn,
  githubVouched,
  proveGithub,
  tokensAgreeIn,
  yourGithubRefusal,
} from "./gh-hosts.ts";

vi.mock(import("../platform/tools.ts"), async (original) => ({
  ...(await original()),
  runTool: vi.fn(),
  exitOfTool: vi.fn(),
}));

afterEach(() => {
  vi.mocked(runTool).mockReset();
  vi.mocked(exitOfTool).mockReset();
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
    expect(githubUserIn("# written by gh\ngithub.com:\n  user: octo-work\n")).toBe("octo-work");
    expect(githubUserIn('"github.com":\n  user: octo-work\n')).toBeUndefined();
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

function hostsWith(active: string | null, own: string | null): string {
  return [
    "github.com:",
    "    users:",
    "        octo-work:",
    ...(own === null ? [] : [`            oauth_token: ${own}`]),
    "    git_protocol: https",
    ...(active === null ? [] : [`    oauth_token: ${active}`]),
    "    user: octo-work",
    "",
  ].join("\n");
}

describe("tokensAgreeIn", () => {
  it("vouches only when the token gh uses first is the account's own", () => {
    expect(tokensAgreeIn(hostsWith("one", "one"), "octo-work")).toBe(true);
    expect(tokensAgreeIn(hostsWith(null, null), "octo-work")).toBe(true);
    expect(tokensAgreeIn(hostsWith(null, "one"), "octo-work")).toBe(false);
    expect(tokensAgreeIn(hostsWith("two", "one"), "octo-work")).toBe(false);
    expect(tokensAgreeIn(hostsWith("one", null), "octo-work")).toBe(false);
    expect(tokensAgreeIn(hostsWith('"one"', "one"), "octo-work")).toBe(true);
    expect(tokensAgreeIn(hostsWith('"o.ne"', "o.ne"), "octo-work")).toBe(false);
    expect(tokensAgreeIn("", "octo-work")).toBe(false);
  });

  it("refuses any form it doesn't read as plain block mappings", () => {
    const flow = [
      "github.com:",
      "    users: {octo-work: {oauth_token: one}}",
      "    user: octo-work",
      "",
    ].join("\n");
    expect(tokensAgreeIn(flow, "octo-work")).toBe(false);
    expect(githubUserIn(flow)).toBeUndefined();
    const forms = [
      "    users: [octo-work]",
      "    users: &kept",
      "    users: *kept",
      "    users: !!map",
      "    - octo-work",
      "    ? users",
    ];
    for (const form of forms) {
      expect(tokensAgreeIn(`github.com:\n${form}\n    user: octo-work\n`, "octo-work")).toBe(false);
    }
    expect(tokensAgreeIn(`---\n${hostsWith(null, null)}`, "octo-work")).toBe(false);
    expect(tokensAgreeIn("github.com: {user: octo-work}\n", "octo-work")).toBe(false);
  });

  it("refuses quoting, scalars and keys gh never writes", () => {
    const refused = [
      ["    users:", "        octo-work:", '            oauth_token: "one', '              two"'],
      ["    users:", "        octo-work:", '            oauth_token: "o\\ne"'],
      ["    users:", "        octo-work:", "            oauth_token: |", "              one"],
      ["    users:", "        octo-work:", "            oauth_token: one", "              two"],
      ["    oauth_token: one", "    oauth_token: two"],
      ["    users:", "        octo-work:", "            oauth_token: one", "        octo-work:"],
      ["    users:", "        octo-work:", "            oauth_token: one", "      stray: x"],
      ["    users:", "        octo-work:", "            oauth_token: one # note"],
    ];
    for (const lines of refused) {
      const text = ["github.com:", ...lines, "    user: octo-work", ""].join("\n");
      expect(tokensAgreeIn(text, "octo-work"), lines.join(" / ")).toBe(false);
    }
    expect(
      tokensAgreeIn(`${hostsWith(null, null)}github.com:\n    user: octo-work\n`, "octo-work"),
    ).toBe(false);
    expect(githubUserIn('github.com:\n    user: "octo-work"\n    user: other\n')).toBeUndefined();
  });

  it("accepts the files gh writes and refuses any other line anywhere", () => {
    const keyring = [
      "github.com:",
      "    users:",
      "        octo-work:",
      "    git_protocol: https",
      "    user: octo-work",
      "",
    ].join("\n");
    expect(githubUserIn(keyring)).toBe("octo-work");
    expect(tokensAgreeIn(keyring, "octo-work")).toBe(true);
    const plain = hostsWith("gho_Synthetic123", "gho_Synthetic123");
    expect(githubUserIn(plain)).toBe("octo-work");
    expect(tokensAgreeIn(plain, "octo-work")).toBe(true);
    const others = `ghe.example.com:\n    user: someone\n${keyring}`;
    expect(tokensAgreeIn(others, "octo-work")).toBe(true);
    for (const root of [
      "? github.com\n: {user: octo-work}",
      '"git\\x68ub.com":\n    user: octo-work',
      "other: {a: b}",
      "other:  two spaces",
      "   odd: indent",
    ]) {
      const text = `${root}\n${keyring}`;
      expect(githubUserIn(text), root).toBeUndefined();
      expect(tokensAgreeIn(text, "octo-work"), root).toBe(false);
    }
  });

  it("reads the quoted all-digit login gh writes, and refuses it twice", () => {
    const digits = [
      "github.com:",
      "    users:",
      '        "123":',
      "            oauth_token: gho_Synthetic123",
      "    git_protocol: https",
      "    oauth_token: gho_Synthetic123",
      '    user: "123"',
      "",
    ].join("\n");
    expect(githubUserIn(digits)).toBe("123");
    expect(tokensAgreeIn(digits, "123")).toBe(true);
    const twice = digits.replace(
      '        "123":\n',
      '        "123":\n            oauth_token: gho_Synthetic123\n        "123":\n',
    );
    expect(githubUserIn(twice)).toBeUndefined();
    expect(tokensAgreeIn(twice, "123")).toBe(false);
    const plainBeside = digits.replace('        "123":\n', '        "123":\n        123:\n');
    expect(githubUserIn(plainBeside)).toBeUndefined();
    expect(githubUserIn("github.com:\n    user: 123\n")).toBeUndefined();
    expect(githubUserIn("github.com:\n    user: null\n")).toBeUndefined();
  });

  it("matches the account key exactly and refuses keys that differ only by case", () => {
    const cased = [
      "github.com:",
      "    users:",
      "        OCTO-WORK:",
      "            oauth_token: gho_SyntheticOne",
      "        octo-work:",
      "            oauth_token: gho_SyntheticTwo",
      "    oauth_token: gho_SyntheticOne",
      "    user: octo-work",
      "",
    ].join("\n");
    expect(tokensAgreeIn(cased, "octo-work")).toBe(false);
    const other = cased.replace(
      "        octo-work:\n            oauth_token: gho_SyntheticTwo\n",
      "",
    );
    expect(tokensAgreeIn(other, "octo-work")).toBe(false);
  });

  it("refuses a github.com entry named twice, whatever form either one takes", () => {
    const flowFirst = [
      "github.com: {user: octo-work, users: {octo-work: {oauth_token: synthetic}}}",
      hostsWith(null, null),
    ].join("\n");
    expect(githubUserIn(flowFirst)).toBeUndefined();
    expect(tokensAgreeIn(flowFirst, "octo-work")).toBe(false);
    for (const spelling of ['"github.com"', "'github.com'", "github.com"]) {
      const twice = `${spelling}:\n    x: y\n${hostsWith(null, null)}`;
      expect(tokensAgreeIn(twice, "octo-work"), spelling).toBe(false);
    }
    expect(githubUserIn("github.com: octo-work\n")).toBeUndefined();
  });
});

describe("githubVouched", () => {
  it("refuses a partial restore that keeps only the account's own token, though gh finds it", async () => {
    vi.mocked(exitOfTool).mockResolvedValue(0);
    const partial = await ghFolder(hostsWith(null, "one"));
    expect(await githubVouched(emptyOverlay, partial, "octo-work")).toBe(false);
    const whole = await ghFolder(hostsWith("one", "one"));
    expect(await githubVouched(emptyOverlay, whole, "octo-work")).toBe(true);
    expect(exitOfTool).toHaveBeenCalledOnce();
  });
});

describe("yourGithubRefusal", () => {
  const stale =
    "Your setup's GitHub sign-in needs a refresh first. Run gh auth login once in a terminal, then sign in here again.";
  const throughGh =
    "Your setup's git signs in to GitHub through gh, but your setup's gh isn't signed in. Run gh auth login once in a terminal, then sign in here again.";
  const helpers = (exitCode: number, stdout: string) => {
    vi.mocked(runTool).mockResolvedValue({ exitCode, stdout, stderr: "" });
  };

  it("vouches for your setup's own GitHub before a profile signs in", async () => {
    vi.mocked(exitOfTool).mockResolvedValue(0);
    expect(await yourGithubRefusal(await ghFolder(hostsWith(null, null)))).toBeUndefined();
    expect(vi.mocked(exitOfTool).mock.calls[0]?.[1]).toContain("octo-work");
    vi.mocked(exitOfTool).mockResolvedValue(1);
    expect(await yourGithubRefusal(await ghFolder(hostsWith(null, null)))).toBe(stale);
    vi.mocked(exitOfTool).mockResolvedValue(0);
    expect(await yourGithubRefusal(await ghFolder(hostsWith(null, "gho_Synthetic")))).toBe(stale);
    expect(await yourGithubRefusal(await ghFolder("github.com:\n    git_protocol: https\n"))).toBe(
      stale,
    );
    expect(await yourGithubRefusal(await ghFolder('"github.com":\n    user: octo-work\n'))).toBe(
      stale,
    );
    expect(runTool).not.toHaveBeenCalled();
  });

  it("with no GitHub in your setup's gh, refuses only when your setup's git signs in through gh", async () => {
    const none = await ghFolder();
    const otherHost = await ghFolder("ghe.example.com:\n    user: someone\n");
    helpers(0, "credential.https://github.com.helper\n!/opt/homebrew/bin/gh auth git-credential\0");
    expect(await yourGithubRefusal(none)).toBe(throughGh);
    expect(await yourGithubRefusal(otherHost)).toBe(throughGh);
    expect(vi.mocked(runTool).mock.calls[0]?.slice(0, 2)).toEqual([
      "git",
      ["config", "--null", "--get-regexp", "^credential\\..*helper$"],
    ]);
    helpers(0, "credential.helper\n!gh auth git-credential\0");
    expect(await yourGithubRefusal(none)).toBe(throughGh);
    helpers(0, "credential.helper\nosxkeychain\0");
    expect(await yourGithubRefusal(none)).toBeUndefined();
    helpers(0, "credential.https://ghe.example.com.helper\n!gh auth git-credential\0");
    expect(await yourGithubRefusal(none)).toBeUndefined();
    helpers(1, "");
    expect(await yourGithubRefusal(none)).toBeUndefined();
    helpers(128, "");
    expect(await yourGithubRefusal(none)).toBe(throughGh);
    vi.mocked(runTool).mockResolvedValue(undefined);
    expect(await yourGithubRefusal(none)).toBe(throughGh);
    expect(exitOfTool).not.toHaveBeenCalled();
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
