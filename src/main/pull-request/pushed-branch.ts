import { isBranchName } from "../../shared/workspace-name.ts";
import { gitReadMs, runGit } from "../workspaces/git-command.ts";

const remoteRef = /^refs\/remotes\/[^/]+\/(.+)$/;

export async function isPushed(
  folder: string,
  branch: string | null,
  { tracked }: Pick<BranchFacts, "tracked">,
  signal: AbortSignal,
): Promise<boolean | undefined> {
  if (branch === null) return false;
  if (!isBranchName(branch)) return undefined;
  const refs = await runGit(
    folder,
    ["for-each-ref", "--format=%(refname)", `refs/remotes/*/${branch}`],
    gitReadMs,
    signal,
  );
  if (refs?.exitCode !== 0) return undefined;
  return tracked || refs.stdout.split("\n").some((line) => remoteRef.exec(line)?.[1] === branch);
}

interface UpstreamRepository {
  owner: string;
  repo: string;
  writtenHost: string | null;
}

export interface BranchFacts {
  tracked: boolean;
  upstream: string | null;
  upstreamRepository: UpstreamRepository | null;
  isDefault: boolean;
}

const upstreamRef = /^refs\/heads\/(.+)$/;
const defaultRef = /^refs\/remotes\/[^/]+\/(.+)$/;
const remoteKey = /^remote\.(.*)\.url$/;
const remoteAddress =
  /^(?:https:\/\/([^/@\s]+)\/|ssh:\/\/(?:[^/@\s]+@)?([^/\s]+)\/|[^/@\s]+@([^/:\s]+):)([A-Za-z0-9][A-Za-z0-9_-]{0,38})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/;

async function configValue(
  folder: string,
  key: string,
  signal: AbortSignal,
): Promise<string | null | undefined> {
  const run = await runGit(folder, ["config", "--get", key], gitReadMs, signal);
  if (run === undefined || run.exitCode > 1) return undefined;
  return run.exitCode === 0 ? run.stdout.trim() : null;
}

async function remoteAddresses(
  folder: string,
  signal: AbortSignal,
): Promise<Map<string, string> | undefined> {
  const run = await runGit(
    folder,
    ["config", "-z", "--get-regexp", "^remote\\..*\\.url$"],
    gitReadMs,
    signal,
  );
  if (run === undefined || run.exitCode > 1) return undefined;
  return new Map(
    run.stdout.split("\0").flatMap((entry): [string, string][] => {
      const [key = "", ...value] = entry.split("\n");
      const name = remoteKey.exec(key)?.[1];
      return name === undefined ? [] : [[name, value.join("\n").trim()]];
    }),
  );
}

function repositoryOf(address: string, isWritten: boolean): UpstreamRepository | null {
  const [, https, ssh, scp, owner, repo] = remoteAddress.exec(address) ?? [];
  const host = https ?? ssh ?? scp;
  if (host === undefined || owner === undefined || repo === undefined) return null;
  return { owner, repo, writtenHost: isWritten ? host.toLowerCase() : null };
}

export async function branchFacts(
  folder: string,
  branch: string | null,
  signal: AbortSignal,
): Promise<BranchFacts | undefined> {
  if (branch === null) {
    return { tracked: false, upstream: null, upstreamRepository: null, isDefault: false };
  }
  if (!isBranchName(branch)) return undefined;
  const merge = await configValue(folder, `branch.${branch}.merge`, signal);
  if (merge === undefined) return undefined;
  const tracked = merge !== null && merge !== "";
  const named = upstreamRef.exec(merge ?? "")?.[1];
  const upstream = named !== undefined && isBranchName(named) ? named : null;
  const remote = await configValue(folder, `branch.${branch}.remote`, signal);
  if (remote === undefined) return undefined;
  const addresses =
    remote === null ? new Map<string, string>() : await remoteAddresses(folder, signal);
  if (addresses === undefined) return undefined;
  const upstreamRepository =
    remote === null ? null : repositoryOf(addresses.get(remote) ?? remote, remote.includes(":"));
  const heads = await runGit(
    folder,
    ["for-each-ref", "--format=%(symref)", "refs/remotes/*/HEAD"],
    gitReadMs,
    signal,
  );
  if (heads?.exitCode !== 0) return undefined;
  const isDefault = heads.stdout.split("\n").some((line) => defaultRef.exec(line)?.[1] === branch);
  return { tracked, upstream, upstreamRepository, isDefault };
}
