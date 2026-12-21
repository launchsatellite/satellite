import { mkdir, readdir, realpath, rm } from "node:fs/promises";
import { join } from "node:path";
import type { BridgeResponse, ProjectView } from "../../shared/bridge-contract.ts";
import { pageSignal } from "../bridge/page-signal.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import type { BridgeHandlers } from "../bridge/registry.ts";
import {
  bornFolder,
  errorCode,
  isSafeFileName,
  sameBornFolder,
  type BornFolder,
} from "../platform/file-system.ts";
import { isFullyQualified, isInsidePath, realpathOrUndefined } from "../platform/paths.ts";
import { AbandonedRun, ToolStopped, type runTool } from "../platform/tools.ts";
import { safeConfig } from "../workspaces/git-command.ts";
import { shownFolder } from "./project-list.ts";

interface CloneOptions {
  shown: boolean;
  home: string;
  choose: (repository: string) => Promise<string | undefined>;
  add: (folder: string) => Promise<ProjectView>;
  hold: (folder: string) => Promise<() => void>;
  run: typeof runTool;
}
export interface ProjectClone {
  handlers: Pick<BridgeHandlers, "cloud.clone" | "cloud.clone-cancel">;
  stop: () => Promise<void>;
}
interface OwnFolder {
  path: string;
  identity: BornFolder;
}
interface Writing {
  ended: Promise<void>;
}
type Ending = "cloned" | "refused" | "unwritten" | "missing" | "stopped" | "unknown";

const cloneLimitMs = 30 * 60_000;
const loggedChars = 500;
const thisComputer = process.platform === "darwin" ? "this Mac" : "this computer";

function refuse(sentence: string): BridgeFailure {
  return new BridgeFailure("refused", sentence);
}

async function makeFolder(parent: string, name: string): Promise<OwnFolder> {
  const path = join(parent, name);
  try {
    await mkdir(path);
  } catch (error) {
    if (errorCode(error) === "EEXIST") {
      throw refuse(
        `${shownFolder(path)} already exists. Choose another folder, or use Add a project.`,
      );
    }
    console.error("Satellite could not make the folder of a clone", error);
    throw refuse(`Satellite couldn't make ${shownFolder(path)}. Choose another folder.`);
  }
  const identity = await bornFolder(path);
  if (identity === undefined) throw refuse(`Satellite couldn't read ${shownFolder(path)}.`);
  return { path, identity };
}

async function removeFolder({ path, identity }: OwnFolder): Promise<boolean> {
  if (!sameBornFolder(await bornFolder(path), identity)) return true;
  return rm(path, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }).then(
    () => true,
    (error: unknown) => {
      console.error("Satellite could not remove the folder of a clone", error);
      return false;
    },
  );
}

export function createProjectClone({
  shown,
  home,
  choose,
  add,
  hold,
  run,
}: CloneOptions): ProjectClone {
  let current: { stop: AbortController; done: Promise<unknown> } | undefined;
  let isClosed = false;
  const runClone = async (
    address: string,
    path: string,
    signal: AbortSignal,
    writing: Writing,
  ): Promise<Ending> => {
    try {
      const ended = await run(
        "git",
        [...safeConfig, "clone", "--quiet", "--no-recurse-submodules", "--", address, path],
        { timeoutMs: cloneLimitMs, signal },
      );
      if (ended === undefined) return "missing";
      if (ended.exitCode === 0) return "cloned";
      console.error("Git could not clone a project", ended.stderr.slice(0, loggedChars));
      return (await readdir(path)).length === 0 ? "refused" : "unwritten";
    } catch (error) {
      console.error("Git did not finish a clone", error);
      if (error instanceof AbandonedRun) writing.ended = error.exited;
      return error instanceof ToolStopped ? "stopped" : "unknown";
    }
  };
  const fill = async (
    repository: string,
    parent: string,
    name: string,
    signal: AbortSignal,
    writing: Writing,
  ): Promise<OwnFolder | undefined> => {
    const isCanceled = () => signal.aborted;
    const folder = await makeFolder(parent, name);
    const place = shownFolder(folder.path);
    let ending: Ending = isCanceled()
      ? "stopped"
      : await runClone(`https://github.com/${repository}.git`, folder.path, signal, writing);
    if (ending === "refused" && !isCanceled()) {
      ending = await runClone(`git@github.com:${repository}.git`, folder.path, signal, writing);
    }
    if (ending !== "cloned" || isCanceled()) {
      if (ending === "unknown" || !(await removeFolder(folder))) {
        throw refuse(
          `The clone stopped, and Satellite left ${place} because something may still use it. Delete that folder before you clone again.`,
        );
      }
      if (isCanceled()) return undefined;
      if (ending === "missing") {
        throw new BridgeFailure(
          "tool-missing",
          "Satellite needs git to clone a project. Install git, then try again.",
        );
      }
      if (ending === "unwritten") {
        throw refuse(
          `Git fetched ${repository} but couldn't write its files here, so Satellite removed the folder. Clone it in a terminal to see why.`,
        );
      }
      throw refuse(
        `Git couldn't clone ${repository}. Check the network and that ${thisComputer} is signed in to GitHub, or clone it in a terminal and use Add a project.`,
      );
    }
    return folder;
  };
  const clone = async (
    repository: string,
    signal: AbortSignal,
  ): Promise<BridgeResponse<"cloud.clone">> => {
    const name = repository.split("/")[1] ?? "";
    if (!isSafeFileName(name) || name.toLowerCase() === ".git" || name.endsWith(".")) {
      throw refuse(`A folder can't be named ${name} here, so clone it in a terminal.`);
    }
    const chosen = await choose(repository);
    if (chosen === undefined || signal.aborted) return { outcome: "canceled" };
    const parent = isFullyQualified(chosen) ? await realpathOrUndefined(chosen) : undefined;
    if (parent === undefined) throw refuse("That folder no longer exists. Choose another one.");
    if (isInsidePath(await realpath(home), parent)) {
      throw refuse("That folder belongs to Satellite itself. Choose another one.");
    }
    const release = await hold(join(parent, name));
    const writing: Writing = { ended: Promise.resolve() };
    const cloned = await fill(repository, parent, name, signal, writing).finally(() => {
      void writing.ended.finally(release);
    });
    await writing.ended;
    if (cloned === undefined) return { outcome: "canceled" };
    const place = shownFolder(cloned.path);
    if (!sameBornFolder(await bornFolder(cloned.path), cloned.identity)) {
      throw refuse(`Something else took ${place} while it was cloned, so Satellite didn't add it.`);
    }
    try {
      return { outcome: "cloned", project: await add(cloned.path), folder: place };
    } catch (error) {
      const reason = error instanceof BridgeFailure ? error.message : "Use Add a project for it.";
      throw refuse(`${name} is cloned into ${place}, but Satellite couldn't add it. ${reason}`);
    }
  };
  return {
    handlers: {
      "cloud.clone": async ({ repository }, owner) => {
        if (!shown) throw refuse("Cloud isn't part of this build yet.");
        if (isClosed) throw refuse("Satellite is closing, so it doesn't start a clone.");
        if (current !== undefined) throw refuse("Satellite is still cloning another project.");
        const stop = new AbortController();
        const done = clone(repository, AbortSignal.any([stop.signal, pageSignal(owner)]));
        current = { stop, done };
        try {
          return await done;
        } finally {
          current = undefined;
        }
      },
      "cloud.clone-cancel": () => {
        current?.stop.abort();
        return Promise.resolve({});
      },
    },
    stop: async () => {
      isClosed = true;
      current?.stop.abort();
      await current?.done.catch(() => undefined);
    },
  };
}
