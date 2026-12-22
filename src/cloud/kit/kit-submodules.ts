import { access, lstat, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { isMissing } from "../../main/platform/file-system.ts";
import { createSlots } from "../../main/projects/slots.ts";
import { runGit } from "../../main/workspaces/git-command.ts";

interface Checkout {
  readonly folder: string;
  readonly embedded: boolean;
}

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

function read(folder: string, until: number, args: string[], extra = {}): Promise<string[]> {
  return inSlot(async () => {
    const answer = await runGit(folder, args, timeLeft(until), undefined, extra);
    if (answer?.exitCode !== 0) throw new Error("Git couldn't read a submodule.");
    return answer.stdout.split(/[\0\n]/).filter((line) => line !== "");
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

async function checkoutsIn(folder: string, until: number): Promise<Checkout[]> {
  const index = await read(folder, until, ["ls-files", "-z", "-s"]);
  const found = await Promise.all(
    index
      .filter((line) => line.startsWith(linkMode))
      .map(async (line): Promise<Checkout[]> => {
        const inside = join(folder, line.slice(line.indexOf("\t") + 1));
        const own = await lstat(join(inside, ".git")).catch(unlessMissing(undefined));
        if (own === undefined) return [];
        const checkout = { folder: inside, embedded: own.isDirectory() };
        return [checkout, ...(await checkoutsIn(inside, until))];
      }),
  );
  return found.flat();
}

function changesIn(folder: string, until: number): Promise<string[]> {
  const args = ["status", "--porcelain", "-z", "--no-renames", "--ignore-submodules=dirty"];
  return read(folder, until, args, { filtersOf: folder });
}

async function onlyCheckedOut(repository: string): Promise<boolean> {
  const log = await readFile(join(repository, "logs", "HEAD"), "utf8").catch(unlessMissing(""));
  const [first = "", ...rest] = log.split("\n").filter((line) => line !== "");
  return (
    /^0+ [^\t]*\tclone: /.test(first) && rest.every((line) => /^[^\t]*\tcheckout: /.test(line))
  );
}

async function holdsCommits(repository: string, until: number): Promise<boolean> {
  const newest = (...pushed: string[]) =>
    read(repository, until, [...inStore, ...newestMade, ...pushed, "--"]);
  if ((await newest()).length === 0) return false;
  return !(await onlyCheckedOut(repository)) || (await newest("HEAD")).length > 0;
}

export async function submodulesHoldWork(folder: string, until: number): Promise<boolean> {
  const place = ["rev-parse", "--path-format=absolute", "--git-path", "modules"];
  const [modules = ""] = await read(folder, until, place);
  const checkouts = await checkoutsIn(folder, until);
  const embedded = checkouts
    .filter((each) => each.embedded)
    .map((each) => join(each.folder, ".git"));
  const stores = await Promise.all(
    [modules, ...embedded.map((own) => join(own, "modules"))].map(repositoriesIn),
  );
  const repositories = [...embedded, ...stores.flat()];
  if (repositories.length === 0) return false;
  const held = await Promise.all([
    changesIn(folder, until).then((all) => all.some((line) => !line.startsWith("??"))),
    ...checkouts.map((each) => changesIn(each.folder, until).then((all) => all.length > 0)),
    ...repositories.map((each) => holdsCommits(each, until)),
  ]);
  return held.includes(true);
}
