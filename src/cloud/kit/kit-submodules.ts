import { access, lstat, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { isMissing } from "../../main/platform/file-system.ts";
import { createSlots } from "../../main/projects/slots.ts";
import { runGit } from "../../main/workspaces/git-command.ts";
import { run } from "./kit-run.ts";

const linkMode = "160000 ";
const inStore = ["--git-dir=.", "--work-tree=."];
const newestMade = [
  ...["rev-list", "-n1", "--exclude=refs/remotes/*", "--exclude=refs/tags/*", "--all"],
  ...["--not", "--remotes"],
];
const inSlot = createSlots(4);

function unlessMissing<T>(fallback: T): (error: unknown) => T {
  return (error) => {
    if (isMissing(error)) return fallback;
    throw error;
  };
}

function timeLeft(until: number): number {
  const left = until - Date.now();
  if (left <= 0) throw new Error("There was no time left to read the submodules.");
  return left;
}

function lines(folder: string, until: number, ...args: string[]): Promise<string[]> {
  return inSlot(async () => {
    const all = ["-C", folder, "--no-optional-locks", ...args];
    const { exitCode, stdout } = await run("git", all, { timeoutMs: timeLeft(until) });
    if (exitCode !== 0) throw new Error("Git couldn't read a submodule.");
    return stdout.split("\n").filter((line) => line !== "");
  });
}

async function repositoriesIn(modules: string): Promise<string[]> {
  const entries = await readdir(modules, { withFileTypes: true }).catch(unlessMissing([]));
  const found = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory())
      .map(async ({ name }) => {
        const folder = join(modules, name);
        const isRepository = await access(join(folder, "HEAD")).then(
          () => true,
          unlessMissing(false),
        );
        if (!isRepository) return repositoriesIn(folder);
        return [folder, ...(await repositoriesIn(join(folder, "modules")))];
      }),
  );
  return found.flat();
}

async function linkedPaths(folder: string, until: number): Promise<string[]> {
  const index = await inSlot(() => runGit(folder, ["ls-files", "-z", "-s"], timeLeft(until)));
  if (index?.exitCode !== 0) throw new Error("Git couldn't list the submodules.");
  return index.stdout
    .split("\0")
    .filter((line) => line.startsWith(linkMode))
    .map((line) => line.slice(line.indexOf("\t") + 1));
}

async function repositoriesInside(folder: string, path: string): Promise<string[]> {
  const own = join(folder, path, ".git");
  const isRepository = await lstat(own).then((entry) => entry.isDirectory(), unlessMissing(false));
  return isRepository ? [own, ...(await repositoriesIn(join(own, "modules")))] : [];
}

async function onlyCheckedOut(repository: string): Promise<boolean> {
  const log = await readFile(join(repository, "logs", "HEAD"), "utf8").catch(unlessMissing(""));
  const [first = "", ...rest] = log.split("\n").filter((line) => line !== "");
  return (
    /^0+ [^\t]*\tclone: /.test(first) && rest.every((line) => /^[^\t]*\tcheckout: /.test(line))
  );
}

async function holdsCommits(repository: string, until: number): Promise<boolean> {
  const read = (...pushed: string[]) =>
    lines(repository, until, ...inStore, ...newestMade, ...pushed, "--");
  if ((await read()).length === 0) return false;
  return !(await onlyCheckedOut(repository)) || (await read("HEAD")).length > 0;
}

export async function submodulesHoldWork(folder: string, until: number): Promise<boolean> {
  const place = ["rev-parse", "--path-format=absolute", "--git-path", "modules"];
  const [modules = ""] = await lines(folder, until, ...place);
  const links = await linkedPaths(folder, until);
  const embedded = await Promise.all(links.map((path) => repositoriesInside(folder, path)));
  const repositories = [...(await repositoriesIn(modules)), ...embedded.flat()];
  if (repositories.length === 0) return false;
  const status = await lines(folder, until, "status", "--porcelain", "--ignore-submodules=none");
  if (status.some((line) => !line.startsWith("??"))) return true;
  const held = await Promise.all(repositories.map((each) => holdsCommits(each, until)));
  return held.includes(true);
}
