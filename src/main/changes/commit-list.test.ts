import { execFile, execFileSync } from "node:child_process";
import { chmod, mkdtemp, realpath, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it, vi } from "vitest";
import { changesLimits } from "../../shared/bridge-contract.ts";
import { parseCommits, readCommits } from "./commit-list.ts";

vi.mock("../platform/user-environment.ts", () => ({
  userEnvironment: () =>
    Promise.resolve(
      Object.fromEntries(
        Object.entries(process.env).filter(
          (entry): entry is [string, string] => entry[1] !== undefined,
        ),
      ),
    ),
}));

const run = promisify(execFile);
const oid = "ab".repeat(20);

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

async function repository() {
  const base = await realpath(await mkdtemp(join(tmpdir(), "satellite-commits-")));
  const config = join(base, "gitconfig");
  await writeFile(config, "[user]\n\tname = Satellite Test\n\temail = test@example.invalid\n");
  process.env["GIT_CONFIG_GLOBAL"] = config;
  process.env["GIT_CONFIG_NOSYSTEM"] = "1";
  const repo = join(base, "repo");
  await run("git", ["init", "-q", "-b", "main", repo]);
  const git = async (...args: string[]) => (await run("git", ["-C", repo, ...args])).stdout.trim();
  const commit = async (subject: string) => {
    await git("commit", "-q", "--allow-empty", "-m", subject);
    return git("rev-parse", "HEAD");
  };
  const writeCommit = (headers: string, message: string | Buffer, parent: string, tree: string) =>
    execFileSync(
      "git",
      ["-C", repo, "hash-object", "-t", "commit", "-w", "--literally", "--stdin"],
      {
        input: Buffer.concat([
          Buffer.from(
            `tree ${tree}\nparent ${parent}\nauthor A <a@example.invalid> 1 +0000\ncommitter A <a@example.invalid> 1 +0000\n${headers}\n`,
          ),
          Buffer.from(message),
        ]),
      },
    )
      .toString()
      .trim();
  return { base, repo, git, commit, writeCommit };
}

describe("parseCommits", () => {
  it("cuts subjects and says when there are more", () => {
    const line = (subject: string) => `commit ${oid}\n>${subject}\n`;
    expect(parseCommits("", 2)).toEqual({ entries: [], more: false });
    expect(parseCommits(line("") + line("x".repeat(300)) + line("third"), 2)).toEqual({
      entries: [
        { oid: oid.slice(0, 7), subject: "" },
        { oid: oid.slice(0, 7), subject: "x".repeat(changesLimits.subjectChars) },
      ],
      more: true,
    });
  });

  it("answers nothing for output it does not know", () => {
    for (const unknown of [
      `commit ${oid}\n>subject`,
      `commit ${oid}\n`,
      `commit ${oid}\nsubject\n`,
      `commit ${oid}\ncommit ${oid}\n`,
      `${oid}\n>subject\n`,
      `commit abc\n>subject\n`,
      `gpg: signature\ncommit ${oid}\n>subject\n`,
    ]) {
      expect(parseCommits(unknown, 50)).toBeNull();
    }
  });
});

describe("readCommits", { timeout: 60_000 }, () => {
  it("lists from the fork, or the last ten without one", async () => {
    const { repo, commit } = await repository();
    let fork = "";
    for (let index = 0; index < 11; index += 1) fork = await commit(`base ${String(index)}`);
    const first = await commit("first");
    const head = await commit("second");
    expect(await readCommits(repo, head, fork)).toEqual({
      entries: [
        { oid: head.slice(0, 7), subject: "second" },
        { oid: first.slice(0, 7), subject: "first" },
      ],
      more: false,
      recent: false,
    });
    expect(await readCommits(repo, head, head)).toEqual({
      entries: [],
      more: false,
      recent: false,
    });
    const recent = await readCommits(repo, head, null);
    expect(recent).toMatchObject({ more: true, recent: true });
    expect(recent?.entries).toHaveLength(10);
    expect(await readCommits(repo, "--all", null)).toBeNull();
  });

  it("reads hostile subjects one to a commit", async () => {
    const { repo, git, commit, writeCommit } = await repository();
    const fork = await commit("base");
    const tree = await git("rev-parse", "HEAD^{tree}");
    let head = fork;
    for (const [headers, message] of [
      ["", `commit ${oid}\nstill the subject\n\nbody\n`],
      ["", "bidi ‮ override\n"],
      ["", Buffer.from([0x62, 0x61, 0x64, 0xff, 0xfe, 0x0a])],
      ["", Buffer.from("before\0commit after\n")],
      ["encoding UTF-16\n", "declared\n"],
      ["encoding ISO-8859-1\n", Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a])],
      ["", "x".repeat(100_000)],
    ] as const) {
      head = writeCommit(headers, message, head, tree);
    }
    await git("config", "i18n.logOutputEncoding", "UTF-16");
    const listed = await readCommits(repo, head, fork);
    expect(listed?.entries).toHaveLength(7);
    const subjects = listed?.entries.map(({ subject }) => subject) ?? [];
    expect(subjects[0]).toHaveLength(changesLimits.subjectChars);
    expect(subjects[1]).toBe("café");
    expect(subjects[3]).toMatch(/^before/);
    expect(subjects[4]).toMatch(/^bad�+$/);
    expect(subjects[5]).toBe("bidi ‮ override");
    expect(subjects[6]).toBe(`commit ${oid} still the subject`);
  });

  it("keeps every commit when messages are empty or name another commit", async () => {
    const { repo, git, commit, writeCommit } = await repository();
    const fork = await commit("base");
    const tree = await git("rev-parse", "HEAD^{tree}");
    const messages = ["", "last\n", "", "", `commit ${oid}\n`, ""];
    const made: string[] = [];
    for (const message of messages) {
      made.push(writeCommit("", message, made.at(-1) ?? fork, tree));
    }
    const expected = made
      .map((each, index) => ({ oid: each.slice(0, 7), subject: (messages[index] ?? "").trim() }))
      .reverse();
    expect(await readCommits(repo, made[0] ?? "", fork)).toEqual({
      entries: expected.slice(-1),
      more: false,
      recent: false,
    });
    expect(await readCommits(repo, made.at(-1) ?? "", fork)).toEqual({
      entries: expected,
      more: false,
      recent: false,
    });
    let head = made.at(-1) ?? "";
    for (let index = 0; index < 5; index += 1) head = writeCommit("", "", head, tree);
    const recent = await readCommits(repo, head, null);
    expect(recent).toMatchObject({ more: true, recent: true });
    expect(recent?.entries.slice(5)).toEqual(expected.slice(0, 5));
  });

  it.skipIf(process.platform === "win32")(
    "never runs a signing program, pager or mailmap the repository names",
    async () => {
      const { base, repo, git, commit, writeCommit } = await repository();
      const fork = await commit("base");
      const signature =
        "gpgsig -----BEGIN PGP SIGNATURE-----\n \n x\n -----END PGP SIGNATURE-----\n";
      const tree = await git("rev-parse", "HEAD^{tree}");
      const head = writeCommit(signature, "signed\n", fork, tree);
      const marker = join(base, "ran");
      const program = join(base, "program");
      await writeFile(program, `#!/bin/sh\ntouch '${marker}'\ncat >/dev/null\n`);
      await chmod(program, 0o700);
      const blob = execFileSync("git", ["-C", repo, "hash-object", "-w", "--stdin"], {
        input: "Other <other@example.invalid> <a@example.invalid>\n",
      })
        .toString()
        .trim();
      for (const [key, value] of [
        ["log.showSignature", "true"],
        ["gpg.program", program],
        ["gpg.openpgp.program", program],
        ["log.mailmap", "true"],
        ["mailmap.blob", blob],
        ["core.pager", program],
        ["pager.rev-list", program],
        ["diff.external", program],
        ["core.fsmonitor", program],
      ] as const) {
        await git("config", key, value);
      }
      expect(await readCommits(repo, head, fork)).toEqual({
        entries: [{ oid: head.slice(0, 7), subject: "signed" }],
        more: false,
        recent: false,
      });
      expect(await exists(marker)).toBe(false);
      await git("log", "-1", head);
      expect(await exists(marker)).toBe(true);
    },
  );
});
