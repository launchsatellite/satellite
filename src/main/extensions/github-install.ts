import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { releaseTag } from "../../shared/extensions/official.ts";
import { BridgeFailure } from "../bridge/registry.ts";
import { runTool } from "../platform/tools.ts";
import { archiveLimits, unpackArchive } from "./archive.ts";
import { extensionsFolder } from "./extension-list.ts";

export type RunGh = (args: readonly string[], timeoutMs: number) => ReturnType<typeof runTool>;
export interface FetchedRelease {
  tag: string;
  sha256: string;
  folder: string;
  done: () => Promise<void>;
}

const archiveName = "extension.zip";
const viewMs = 30_000;
const downloadMs = 180_000;
const released = z.object({ tagName: releaseTag });
const missingGh =
  "Satellite installs from GitHub through gh. Install the GitHub CLI and sign in, then try again.";

const runGh: RunGh = (args, timeoutMs) => runTool("gh", args, { timeoutMs });

async function gh(run: RunGh, args: string[], timeoutMs: number, failure: string) {
  const ran = await run(args, timeoutMs).catch(() => {
    throw new BridgeFailure("failed", failure);
  });
  if (ran === undefined) throw new BridgeFailure("tool-missing", missingGh);
  if (ran.exitCode !== 0) throw new BridgeFailure("failed", failure);
  return ran.stdout;
}

export async function latestTag(repository: string, run: RunGh = runGh): Promise<string> {
  const failure = `Satellite couldn't find a release of ${repository}. Check the name and that gh is signed in.`;
  const printed = await gh(
    run,
    ["release", "view", "-R", repository, "--json", "tagName"],
    viewMs,
    failure,
  );
  try {
    return released.parse(JSON.parse(printed)).tagName;
  } catch {
    throw new BridgeFailure("failed", failure);
  }
}

export async function fetchRelease(
  home: string,
  repository: string,
  tag: string | null,
  run: RunGh = runGh,
): Promise<FetchedRelease> {
  const chosen = tag ?? (await latestTag(repository, run));
  await mkdir(extensionsFolder(home), { recursive: true, mode: 0o700 });
  const temp = await mkdtemp(join(extensionsFolder(home), ".incoming-"));
  const done = () => rm(temp, { recursive: true, force: true });
  try {
    const download = join(temp, "download");
    const archive = join(download, archiveName);
    await gh(
      run,
      ["release", "download", chosen, "-R", repository, "-p", archiveName, "-D", download],
      downloadMs,
      `Satellite couldn't download ${archiveName} from ${repository} at ${chosen}.`,
    );
    const info = await lstat(archive).catch(() => undefined);
    if (info?.isFile() !== true || info.size > archiveLimits.totalBytes) {
      throw new BridgeFailure("refused", `That release has no ${archiveName} Satellite can use.`);
    }
    await gh(
      run,
      [
        "attestation",
        "verify",
        archive,
        "-R",
        repository,
        "--signer-repo",
        repository,
        "--source-ref",
        `refs/tags/${chosen}`,
        "--deny-self-hosted-runners",
      ],
      viewMs,
      `The ${archiveName} of ${chosen} isn't attested by a workflow of ${repository} on that tag, so Satellite didn't install it.`,
    );
    const hash = createHash("sha256");
    await pipeline(createReadStream(archive), hash);
    const folder = join(temp, "files");
    await mkdir(folder);
    await unpackArchive(archive, folder);
    return { tag: chosen, sha256: hash.digest("hex"), folder, done };
  } catch (error) {
    await done();
    throw error;
  }
}
