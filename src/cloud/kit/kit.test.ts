import { execFile, execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { bridgeLimits } from "../../shared/bridge-contract.ts";
import { copyReport, kitArguments, type KitVerb } from "../kit-calls.ts";
import { storyOf } from "./kit-events.ts";

const kit = fileURLToPath(new URL("./kit.ts", import.meta.url));
const copy = "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11";
const prepared = { copy, repository: "acme/shop", setup: "echo made > made.txt" };
const gh = `#!/bin/sh
case "$1 $2" in
  "auth status") echo "  Logged in to github.com account octocat (keyring)" ;;
  "api user") cat "$HOME/user.json" 2>/dev/null || echo '{"id":583231,"login":"octocat","name":null}' ;;
  "repo clone") git clone -q "$SEED" "$4" ;;
esac
`;

function machine() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "satellite-kit-")));
  const bin = join(home, "bin");
  const seed = join(home, "seed");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), gh);
  writeFileSync(join(bin, "flock"), "#!/bin/sh\nexit 1\n");
  for (const tool of ["gh", "flock"]) chmodSync(join(bin, tool), 0o755);
  writeFileSync(join(home, ".bash_profile"), 'PATH="$HOME/bin:$PATH"\n');
  const env = {
    HOME: home,
    SHELL: "/bin/bash",
    SEED: seed,
    PATH: `${bin}${delimiter}${process.env["PATH"] ?? ""}`,
    GIT_CONFIG_NOSYSTEM: "1",
  };
  const author = ["-c", "user.name=octocat", "-c", "user.email=octocat@example.com"];
  const git = (folder: string, ...args: string[]) =>
    execFileSync("git", [...author, "-C", folder, ...args], { env, encoding: "utf8" });
  mkdirSync(seed);
  git(seed, "init", "-q", "-b", "main");
  writeFileSync(join(seed, "README.md"), "Shop\n");
  git(seed, "add", ".");
  git(seed, "commit", "-qm", "chore: start");
  const call = (verb: KitVerb, request: object, input = "") =>
    spawnSync(process.execPath, [kit, verb, JSON.stringify(request)], {
      env,
      input,
      encoding: "utf8",
    });
  const report = () =>
    copyReport.parse(JSON.parse(call("report", { since: null, waitMs: 0 }).stdout));
  return { home, env, git, call, report };
}

const tmux = `#!/bin/bash
[[ " $* " == *" new-session "* ]] || exit 1
while [[ $1 != -- ]]; do [[ $1 == -c ]] && cd "$2"; shift; done
shift
words=()
for word in "$@"; do [[ $word == ";" ]] && break; words+=("$word"); done
exec env -i HOME="$HOME" PATH="$PATH" "\${words[@]}"
`;

describe.skipIf(process.platform === "win32")("the script in a copy", () => {
  it("clones, runs the setup and shows the project with its worktrees", () => {
    const { home, git, call, report } = machine();
    writeFileSync(join(home, "bin", "grok"), "#!/bin/sh\n", { mode: 0o755 });
    expect(call("prepare", prepared).status).toBe(0);
    expect(call("make", {}).status).toBe(0);
    const folder = join(home, "projects", "shop");
    git(folder, "worktree", "add", "-q", "-b", "fix/cart", ".claude/worktrees/cart");
    const seen = report();
    expect(seen).toMatchObject({ step: "ready", setup: "done", github: { account: "octocat" } });
    expect(seen.workspaces).toMatchObject([
      { key: "main", branch: "main", changed: 1, folder },
      { name: "cart", branch: "fix/cart", inside: "main" },
    ]);
    expect(seen.unpushed).toEqual({ names: ["main"], more: 0 });
    expect(seen.agents).toContain("grok");

    const workspace = { projectId: copy, workspace: "main" };
    const request = { workspace, view: "uncommitted", path: "made.txt" };
    const diff = call("ask", { channel: "changes.file", request });
    expect(JSON.parse(diff.stdout)).toEqual({
      ok: true,
      value: { kind: "text", original: "", modified: "made\n" },
    });
  }, 60_000);

  it("shows and opens the same worktrees while git can't list them, and never one whose folder is gone", () => {
    const { home, git, call, report } = machine();
    writeFileSync(join(home, "bin", "tmux"), tmux, { mode: 0o755 });
    call("prepare", { ...prepared, setup: "" });
    call("make", {});
    const folder = join(home, "projects", "shop");
    const real = execFileSync("/bin/sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
    const shim = join(home, "bin", "git");
    const busy = `#!/bin/sh\ncase "$*" in *"worktree list"*) exit 1 ;; esac\nexec '${real}' "$@"\n`;
    writeFileSync(shim, busy, { mode: 0o755 });
    expect(report().workspaces).toMatchObject([{ key: "main", branch: "main" }]);
    rmSync(shim);
    const relative = ["-c", "worktree.useRelativePaths=true"];
    git(folder, "worktree", "add", "-q", "-b", "fix/cart", ".claude/worktrees/cart");
    git(folder, ...relative, "worktree", "add", "-q", "-b", "fix/near", join(home, "near"));
    for (const name of ["gone", "half"]) {
      git(folder, "worktree", "add", "-q", "-b", name, join(home, name));
    }
    writeFileSync(join(folder, ".git", "worktrees", "half", "locked"), "initializing");
    const gone = report().workspaces.find(({ name }) => name === "gone")?.key;
    renameSync(join(home, "gone"), join(home, "moved"));
    const keys = () => report().workspaces.map(({ key, name, folder: at }) => [key, name, at]);
    const before = keys();
    expect(before.map(([, name]) => name)).toEqual([null, "near", "cart"]);

    writeFileSync(shim, busy, { mode: 0o755 });
    expect(keys()).toEqual(before);
    expect(report().unpushed).toBeNull();
    const open = (id: string, workspace: string | null | undefined) =>
      call("open", {
        ...{ id, program: "custom", agent: `custom:${copy}`, workspace, firstMessage: null },
        command: ["bash", "-c", 'pwd > "$HOME/at"'],
      });
    for (const [index, [key, , at]] of before.entries()) {
      open(`${String(index)}${copy.slice(1)}`, key);
      expect(readFileSync(join(home, "at"), "utf8").trim()).toBe(at);
      const request = { workspace: { projectId: copy, workspace: key }, folders: [""] };
      const files = call("ask", { channel: "files.list", request });
      expect(JSON.parse(files.stdout)).toMatchObject({ ok: true });
    }
    expect(open(copy, gone).stderr).toBe("That worktree is gone from this copy.\n");
  }, 60_000);

  it("compares with the pull request's base in the asks that follow its read", () => {
    const { home, git, call } = machine();
    git(join(home, "seed"), "branch", "dev");
    call("prepare", { ...prepared, setup: "" });
    call("make", {});
    const folder = join(home, "projects", "shop");
    git(folder, "switch", "-qc", "fix/cart");
    git(folder, "push", "-q", "origin", "fix/cart");
    const workspace = { projectId: copy, workspace: "main" };
    const list = { channel: "changes.list", request: { workspace, view: "branch" } };
    const listedBase = () =>
      z
        .object({ value: z.object({ base: z.string() }) })
        .parse(JSON.parse(call("ask", list).stdout)).value.base;
    expect(listedBase()).toBe("origin/main");
    const view = {
      number: 7,
      url: "https://github.com/acme/shop/pull/7",
      state: "OPEN",
      baseRefName: "dev",
      headRefName: "fix/cart",
      isCrossRepository: false,
      checks: [],
    };
    const nodes = [{ number: 7, state: "OPEN", authorAssociation: "OWNER" }];
    const threads = { data: { repository: { pullRequests: { nodes } } } };
    writeFileSync(join(home, "view.json"), JSON.stringify(view));
    writeFileSync(join(home, "threads.json"), JSON.stringify(threads));
    const answers =
      '#!/bin/sh\n[ "$1" = pr ] && cat "$HOME/view.json" || cat "$HOME/threads.json"\n';
    writeFileSync(join(home, "bin", "gh"), answers);
    const read = { channel: "pullRequest.read", request: { workspace, detail: false } };
    expect(JSON.parse(call("ask", read).stdout)).toMatchObject({ value: { kind: "found" } });
    expect(listedBase()).toBe("origin/dev");
  }, 60_000);

  it("names every piece of work that isn't on GitHub, wherever it sits", () => {
    const { home, git, call, report } = machine();
    call("prepare", { ...prepared, setup: "" });
    call("make", {});
    const folder = join(home, "projects", "shop");
    expect(report().unpushed).toEqual({ names: [], more: 0 });
    git(folder, "switch", "-qc", "feat/left");
    git(folder, "commit", "-qm", "feat: one", "--allow-empty");
    git(folder, "commit", "-qm", "feat: two", "--allow-empty");
    git(folder, "switch", "-q", "main");
    git(folder, "worktree", "add", "-q", "--detach", ".claude/worktrees/loose");
    git(join(folder, ".claude/worktrees/loose"), "commit", "-qm", "fix: loose", "--allow-empty");
    writeFileSync(join(folder, "README.md"), "Changed\n");
    git(folder, "stash");
    const seen = report();
    expect(seen.unpushed?.names.toSorted()).toEqual(["feat/left", "git-stash", "loose"]);
    expect(seen.workspaces).toMatchObject([{ key: "main" }, { name: "loose", branch: null }]);
    renameSync(join(folder, ".git"), join(folder, "git"));
    expect(report().unpushed).toBeNull();
  }, 60_000);

  it("names a worktree past the ones it shows, since nobody read its changed files", () => {
    const { home, git, call, report } = machine();
    call("prepare", { ...prepared, setup: "" });
    call("make", {});
    const folder = join(home, "projects", "shop");
    for (let index = 0; index < bridgeLimits.outsideWorktreesPerProject + 2; index += 1) {
      const name = `task-${String(index)}`;
      git(folder, "worktree", "add", "-q", "-b", `feat/${name}`, join(home, "trees", name));
    }
    const listed = git(folder, "worktree", "list", "--porcelain")
      .split("\n")
      .flatMap((line) => (line.startsWith("worktree ") ? [line.slice("worktree ".length)] : []));
    const last = listed.at(-1) ?? "";
    rmSync(listed[1] ?? "", { recursive: true });
    writeFileSync(join(last, "new.ts"), "export {};\n");
    const seen = report();
    expect(seen.workspaces).toHaveLength(bridgeLimits.outsideWorktreesPerProject + 1);
    expect(seen.unpushed).toEqual({ names: [`feat/${basename(last)}`], more: 0 });
  }, 60_000);

  it("names work left only inside a submodule, and stays quiet about one as it was fetched", () => {
    const { home, git, call, report } = machine();
    const seed = join(home, "seed");
    const local = ["-c", "protocol.file.allow=always", "submodule"];
    const repository = (name: string) => {
      const folder = join(home, name);
      mkdirSync(folder);
      git(folder, "init", "-q", "-b", "main");
      git(folder, "commit", "-qm", "chore: start", "--allow-empty");
      return folder;
    };
    const inner = repository("inner");
    const library = repository("library");
    git(library, "switch", "-q", "--detach");
    git(library, ...local, "add", "-q", inner, "deep/inner");
    git(library, "commit", "-qm", "chore: release");
    git(library, "tag", "v1");
    git(library, "switch", "-q", "main");
    git(seed, ...local, "add", "-q", library, "libs/one");
    git(join(seed, "libs/one"), "switch", "-q", "--detach", "v1");
    git(seed, "add", ".");
    git(seed, "commit", "-qm", "feat: library");

    call("prepare", { ...prepared, setup: "" });
    call("make", {});
    const folder = join(home, "projects", "shop");
    const tree = join(folder, ".claude/worktrees/cart");
    git(folder, "worktree", "add", "-q", "-b", "fix/cart", tree);
    const fetchAll = (place: string) =>
      git(place, ...local, "update", "-q", "--init", "--recursive");
    fetchAll(folder);
    fetchAll(tree);
    const names = () => report().unpushed?.names;
    expect(names()).toEqual([]);

    const one = join(tree, "libs/one");
    git(one, "commit", "-qm", "fix: only here", "--allow-empty");
    git(tree, "commit", "-qam", "fix: library");
    git(tree, "push", "-q", "origin", "fix/cart");
    expect(names()).toEqual(["fix/cart"]);
    git(one, "push", "-q", "origin", "HEAD:refs/heads/fix");
    expect(names()).toEqual([]);

    const deep = join(folder, "libs/one/deep/inner");
    writeFileSync(join(deep, "new.ts"), "export {};\n");
    expect(names()).toEqual(["main"]);
    git(deep, "add", ".");
    git(deep, "stash");
    expect(names()).toEqual(["main"]);
    git(deep, "stash", "drop", "-q");
    expect(names()).toEqual([]);
    git(deep, "commit", "-qm", "fix: deep", "--allow-empty");
    git(folder, ...local, "deinit", "-q", "-f", "--all");
    expect(names()).toEqual(["main"]);
    git(
      join(folder, ".git/modules/libs/one/modules/deep/inner"),
      "--git-dir=.",
      "--work-tree=.",
      "push",
      "-q",
      "origin",
      "HEAD:refs/heads/fix",
    );
    expect(names()).toEqual([]);

    const own = join(folder, "own");
    mkdirSync(own);
    git(own, "init", "-q");
    git(own, "commit", "-qm", "feat: own", "--allow-empty");
    git(folder, "add", "own");
    git(folder, "commit", "-qm", "feat: own");
    git(folder, "push", "-q", "origin", "main:refs/heads/own");
    expect(names()).toEqual(["main"]);
  }, 120_000);

  it("starts no program a repository or its submodule names in its config", () => {
    const { home, git, call, report } = machine();
    const seed = join(home, "seed");
    const library = join(home, "library");
    const local = ["-c", "protocol.file.allow=always", "submodule"];
    git(home, "init", "-q", "-b", "main", library);
    for (const place of [library, seed]) {
      writeFileSync(join(place, "a.txt"), "one\n");
      writeFileSync(join(place, ".gitattributes"), "*.txt filter=planted\n");
      git(place, "add", ".");
      git(place, "commit", "-qm", "feat: files");
    }
    git(seed, ...local, "add", "-q", library, "lib");
    git(seed, "commit", "-qm", "feat: library");
    call("prepare", { ...prepared, setup: "" });
    call("make", {});
    const folder = join(home, "projects", "shop");
    git(folder, ...local, "update", "-q", "--init");
    const hits = join(home, "hits");
    const plant = (name: string) => {
      const program = join(home, name);
      writeFileSync(program, `#!/bin/sh\necho ${name} >> "${hits}"\ncat\n`, { mode: 0o755 });
      return program;
    };
    const signed = git(folder, "cat-file", "commit", "HEAD").replace(
      "\n\n",
      "\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n planted\n -----END PGP SIGNATURE-----\n\n",
    );
    writeFileSync(join(home, "signed"), signed);
    const commit = git(folder, "hash-object", "-t", "commit", "-w", join(home, "signed")).trim();
    git(folder, "branch", "signed", commit);
    git(folder, "update-ref", "--create-reflog", "-m", "signed", "refs/stash", commit);
    const places = [folder, join(folder, "lib")];
    for (const [index, place] of places.entries()) {
      const name = String(index);
      git(place, "config", "core.fsmonitor", plant(`monitor-${name}`));
      git(place, "config", "filter.planted.clean", plant(`clean-${name}`));
      git(place, "config", "gpg.program", plant(`gpg-${name}`));
      git(place, "config", "log.showSignature", "true");
      utimesSync(join(place, "a.txt"), 1, 1);
    }
    expect(report().unpushed?.names.toSorted()).toEqual(["git-stash", "signed"]);
    expect(existsSync(hits)).toBe(false);
    git(folder, "status");
    git(folder, "log", "-1", "signed");
    expect(new Set(readFileSync(hits, "utf8").trim().split("\n"))).toEqual(
      new Set(["monitor-0", "clean-0", "gpg-0", "monitor-1", "clean-1"]),
    );
  }, 60_000);

  it("doesn't wait for what a setup command leaves running, and repeats it when asked", () => {
    const { home, call, report } = machine();
    const folder = join(home, "projects", "shop");
    call("prepare", { ...prepared, setup: "sleep 20 & echo started" });
    const begun = Date.now();
    call("make", {});
    expect(Date.now() - begun).toBeLessThan(15_000);
    expect(report()).toMatchObject({ step: "ready", setup: "done" });
    expect(Date.now() - report().activeAt).toBeLessThan(60_000);
    expect(call("setup", { setup: "exit 3" }).status).toBe(0);
    expect(report().setup).toBe("running");
    call("make", {});
    expect(report()).toMatchObject({ step: "ready", setup: "failed" });
    expect(existsSync(folder)).toBe(true);
    expect(call("setup", { setup: "echo a\0b" }).status).not.toBe(0);
    expect(report()).toMatchObject({ setup: "failed", setupCommand: "exit 3" });
    const record = join(home, ".satellite", "copy.json");
    const held = z.record(z.string(), z.unknown()).parse(JSON.parse(readFileSync(record, "utf8")));
    writeFileSync(record, JSON.stringify({ ...held, setup: "echo a\0b", setupState: "running" }));
    expect(call("make", {}).status).toBe(0);
    expect(report()).toMatchObject({ step: "ready", setup: "failed" });
  }, 60_000);

  it("says why a clone failed and tries again when asked", () => {
    const { home, git, call, report } = machine();
    renameSync(join(home, "seed"), join(home, "gone"));
    call("prepare", prepared);
    call("make", {});
    const failed = report();
    expect(failed.step).toBe("failed");
    expect(failed.problem).toContain("seed");
    renameSync(join(home, "gone"), join(home, "seed"));
    call("prepare", prepared);
    call("make", {});
    expect(report()).toMatchObject({ step: "ready", problem: null });
    expect(git(join(home, "projects", "shop"), "branch", "--show-current")).toBe("main\n");
  }, 60_000);

  it("shows a conflict with the base to several readers at once", async () => {
    const { home, env, git, call } = machine();
    call("prepare", { ...prepared, setup: "" });
    call("make", {});
    const folder = join(home, "projects", "shop");
    const seed = join(home, "seed");
    writeFileSync(join(seed, "README.md"), "Theirs\n");
    git(seed, "commit", "-qam", "docs: theirs");
    git(folder, "switch", "-qc", "feat/ours");
    writeFileSync(join(folder, "README.md"), "Ours\n");
    git(folder, "commit", "-qam", "docs: ours");
    git(folder, "fetch", "-q");
    const workspace = { projectId: copy, workspace: "main" };
    const request = { channel: "changes.list", request: { workspace, view: "branch" } };
    const args = [kit, "ask", JSON.stringify(request)];
    const ask = () => promisify(execFile)(process.execPath, args, { env, encoding: "utf8" });
    const answers = await Promise.all(Array.from({ length: 6 }, ask));
    for (const { stdout } of answers) expect(stdout).toContain('"names":["README.md"]');
  }, 60_000);

  it("drops what the base signed in with, and only for a new copy", () => {
    const { home, call, report } = machine();
    const signIns = [
      ".claude/.credentials.json",
      ".codex/auth.json",
      ".codex/.credentials.json",
      ".grok/auth.json",
      ".config/gh/hosts.yml",
      ".git-credentials",
      ".gitconfig",
      ".netrc",
    ].map((file) => join(home, file));
    for (const folder of [".claude", ".codex", ".grok", ".config/gh"]) {
      mkdirSync(join(home, folder), { recursive: true });
    }
    const signIn = () => {
      for (const file of signIns) writeFileSync(file, "{}");
    };
    const left = () => signIns.filter((file) => existsSync(file)).length;
    signIn();
    writeFileSync(join(home, ".claude.json"), '{"primaryApiKey":"k","theme":"dark"}');
    writeFileSync(
      join(home, ".npmrc"),
      "//registry.npmjs.org/:_authToken=t\nkey=secret\nprefix=/opt\n",
    );
    call("prepare", prepared);
    expect(left()).toBe(0);
    expect(readFileSync(join(home, ".claude.json"), "utf8")).toBe('{"theme":"dark"}');
    expect(readFileSync(join(home, ".npmrc"), "utf8")).toBe("prefix=/opt");
    signIn();
    call("prepare", { ...prepared, repository: "acme/renamed" });
    expect(left()).toBe(signIns.length);
    expect(report().step).toBe("github");
    writeFileSync(join(home, ".satellite", "copy.json"), "{}");
    expect(call("prepare", prepared).stderr).toContain("can't read");
    expect(left()).toBe(signIns.length);
  }, 60_000);

  it("hands variables to the setup and to new sessions as they are, and only good ones", () => {
    const { home, call, report } = machine();
    writeFileSync(join(home, "bin", "tmux"), tmux, { mode: 0o755 });
    const value = '$(touch made) `id` "q" \\ ; é';
    const variables = [
      { name: "word", value },
      { name: "EMPTY", value: "" },
    ];
    call("prepare", { ...prepared, setup: "" });
    call("make", {});
    const before = report();
    expect(call("variables", { variables }).status).toBe(0);
    expect(report()).toMatchObject({ variables, setupCommand: "" });
    expect(statSync(join(home, ".satellite", "variables.json")).mode & 0o777).toBe(0o600);
    expect(report().stamp).not.toBe(before.stamp);
    const folder = join(home, "projects", "shop");
    const show = `printf '%s|' "$word" "\${EMPTY-unset}" "$1" "$2" > seen.txt`;
    call("setup", { setup: show });
    call("make", {});
    expect(readFileSync(join(folder, "seen.txt"), "utf8")).toBe(`${value}||||`);
    const open = {
      ...{ id: copy, program: "custom", agent: `custom:${copy}`, workspace: "main" },
      ...{ command: ["bash", "-c", show, "agent", "", "two words"], firstMessage: null },
    };
    call("open", open);
    expect(readFileSync(join(folder, "seen.txt"), "utf8")).toBe(`${value}|||two words|`);
    expect(existsSync(join(folder, "made"))).toBe(false);

    for (const refused of [
      [{ name: "PATH", value: "/tmp" }],
      [{ name: "OPTIND", value: "a[$(touch made)]" }],
      [{ name: "RANDOM", value: "1" }],
      [{ name: "BASH_ARGV0", value: "x" }],
      [{ name: "A-B", value: "" }],
      [{ name: "A", value: "one\ntwo" }],
      [variables[0], variables[0]],
    ]) {
      expect(call("variables", { variables: refused }).status).toBe(1);
    }
    writeFileSync(join(home, ".satellite", "variables.json"), '[{"name":"PATH","value":"/tmp"}]');
    expect(report().variables).toEqual([]);
  }, 60_000);

  it("keeps a session's title out of the report's stamp and still answers it", () => {
    const { home, call, report } = machine();
    const panes = `#!/bin/bash
if [[ " $* " == *" list-panes "* && -f $HOME/title ]]; then printf '${copy}\\t1\\t1\\t1\\t%s\\n' "$(cat "$HOME/title")"; exit 0; fi
${tmux.slice(tmux.indexOf("\n") + 1)}`;
    writeFileSync(join(home, "bin", "tmux"), panes, { mode: 0o755 });
    call("prepare", { ...prepared, setup: "" });
    call("make", {});
    const open = {
      ...{ id: copy, program: "custom", agent: `custom:${copy}`, workspace: "main" },
      ...{ command: ["true"], firstMessage: null },
    };
    call("open", open);
    writeFileSync(join(home, "title"), "Working one");
    const before = report();
    writeFileSync(join(home, "title"), "Working two");
    const after = report();
    expect(after.sessions.map(({ title }) => title)).toEqual(["Working two"]);
    expect(after.stamp).toBe(before.stamp);
  }, 60_000);

  it("names the interrupt hook only when the copy's Claude Code is known to have it", () => {
    const { home, call } = machine();
    writeFileSync(join(home, "bin", "tmux"), tmux, { mode: 0o755 });
    writeFileSync(join(home, ".bash_profile"), 'PATH="$HOME/bin:$PATH"\necho "Welcome to 9.9.9"\n');
    call("prepare", { ...prepared, setup: "" });
    call("make", {});
    const hooked = (version: string) => {
      writeFileSync(join(home, "bin", "claude"), `#!/bin/sh\n${version}\n`, { mode: 0o755 });
      call("open", {
        ...{ id: copy, program: "claude", agent: "claude", workspace: "main" },
        ...{ command: null, firstMessage: null },
      });
      return readFileSync(join(home, ".satellite", "sessions", copy, "settings.json"), "utf8");
    };
    expect(hooked("echo '2.1.335 (Claude Code)'")).toContain('"Interrupt"');
    for (const version of ["echo '2.1.334 (Claude Code)'", "exit 1", "echo unknown"]) {
      const settings = hooked(version);
      expect(settings).toContain('"Stop"');
      expect(settings).not.toContain('"Interrupt"');
    }
  }, 60_000);

  it("attaches again only to a session that is still open", () => {
    const { home, call } = machine();
    call("prepare", { ...prepared, setup: "" });
    call("make", {});
    const open = {
      ...{ id: copy, program: "custom", agent: `custom:${copy}`, workspace: "main" },
      ...{ command: ["true"], firstMessage: null, attach: true },
    };
    const refused = call("open", open);
    expect([refused.status, refused.stderr]).toEqual([
      1,
      "That session was closed, so Satellite didn't start it again.\n",
    ]);
    expect(existsSync(join(home, ".satellite", "sessions", copy))).toBe(false);
  }, 60_000);

  it("names commits after the account you change to, forgets it when the new one is unknown, and leaves a name of your own", () => {
    const { home, git, call } = machine();
    call("prepare", { ...prepared, setup: "" });
    call("make", {});
    const email = () => git(home, "config", "--global", "user.email").trim();
    expect(email()).toBe("583231+octocat@users.noreply.github.com");
    for (const [id, login] of [
      [8, "octo_acme"],
      [7, "acme-dev"],
    ] as const) {
      writeFileSync(join(home, "user.json"), JSON.stringify({ id, login, name: null }));
      expect(call("account", {}).status).toBe(0);
      expect(email()).toBe(`${String(id)}+${login}@users.noreply.github.com`);
    }
    writeFileSync(join(home, "user.json"), "not an account");
    call("account", {});
    expect(() => email()).toThrow();
    git(home, "config", "--global", "user.email", "me@acme.example");
    call("account", {});
    expect(email()).toBe("me@acme.example");
  }, 60_000);

  it("keeps a long turn's events short without losing the turn", () => {
    const { home, call } = machine();
    const session = join(home, ".satellite", "sessions", copy);
    mkdirSync(session, { recursive: true });
    const events = join(session, "events");
    const asked = { at: 1, conversation: copy, event: { name: "UserPromptSubmit" } };
    const line = { at: 1, conversation: null, event: { name: "PostToolUse", agent: "" } };
    const long = `${JSON.stringify(asked)}\n${`${JSON.stringify(line)}\n`.repeat(9000)}`;
    writeFileSync(events, long);
    expect(call("key", { id: copy, name: "Interrupted", since: 1 }).status).toBe(0);
    const kept = readFileSync(events, "utf8").split("\n");
    expect(kept.length).toBeLessThan(600);
    expect(kept[0]).toContain("UserPromptSubmit");
    expect(kept[0]).toContain(copy);
    expect(kept.at(-2)).toContain("Interrupted");
    expect(storyOf(kept.join("\n"), "main", []).state.status).toBe("idle");
  }, 60_000);

  it("prepares the Deck's copy once, and leaves one in use as it is", () => {
    const { home, call, report } = machine();
    const deck = { copy: "deck", repository: null, setup: "" };
    expect(call("report", { since: null, waitMs: 0 }).stderr).toContain("isn't prepared");
    call("prepare", deck);
    const signIn = join(home, ".claude", ".credentials.json");
    mkdirSync(join(home, ".claude"), { recursive: true });
    writeFileSync(signIn, "{}");
    expect(call("prepare", deck).status).toBe(0);
    expect(existsSync(signIn)).toBe(true);
    expect(report().step).toBe("ready");
  }, 60_000);

  it("prepares one at a time, so a later one keeps what an earlier one made ready", async () => {
    const { home, env, call, report } = machine();
    const deck = { copy: "deck", repository: null, setup: "" };
    const lock = join(home, ".satellite", "prepare.lock");
    const record = join(home, ".satellite", "copy.json");
    mkdirSync(join(home, ".satellite"), { recursive: true });
    writeFileSync(lock, String(process.pid));
    const args = [kit, "prepare", JSON.stringify(deck)];
    const later = promisify(execFile)(process.execPath, args, { env, encoding: "utf8" });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(existsSync(record)).toBe(false);
    const ready = { ...deck, step: "ready", setupState: "none", problem: null };
    writeFileSync(record, JSON.stringify(ready));
    const signIn = join(home, ".claude", ".credentials.json");
    mkdirSync(join(home, ".claude"), { recursive: true });
    writeFileSync(signIn, "{}");
    renameSync(lock, `${lock}.done`);
    await later;
    expect(existsSync(signIn)).toBe(true);
    expect(existsSync(lock)).toBe(false);
    const ended = spawnSync(process.execPath, ["-e", ""]).pid;
    writeFileSync(lock, String(ended));
    expect(call("prepare", deck).status).toBe(0);
    expect(report().step).toBe("ready");
  }, 60_000);

  it("answers only the requests it lists", () => {
    const { call } = machine();
    call("prepare", { copy: "deck", repository: null, setup: "" });
    expect(call("ask", { channel: "projects.remove", request: {} }).stderr).toContain("channel");
    expect(() => kitArguments("close", { id: "x; rm" })).toThrow();
    const open = {
      ...({
        id: copy,
        program: "custom",
        agent: null,
        workspace: "main",
        firstMessage: null,
      } as const),
      command: ["bash", "-c", "true\0"],
    };
    expect(() => kitArguments("open", open)).toThrow();
    expect(() =>
      kitArguments("open", { ...open, command: ["bash", "-c", "true", ""] }),
    ).not.toThrow();
  }, 60_000);
});
