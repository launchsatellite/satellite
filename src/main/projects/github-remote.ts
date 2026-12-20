import { githubRepository } from "../../shared/extensions/official.ts";
import { runTool } from "../platform/tools.ts";
import { gitReadTimeoutMs } from "./repository-check.ts";

const remote =
  /^(?:https?:\/\/(?:[^@/\s]+@)?(?:www\.)?github\.com\/|(?:ssh:\/\/)?git@(?:ssh\.)?github\.com(?::\d+)?[:/])(.+?)(?:\.git)?\/?$/i;

const noSuchRemote = 2;

export function githubRepositoryOf(address: string): string | null {
  const repository = githubRepository.safeParse(remote.exec(address.trim())?.[1]);
  return repository.success ? repository.data : null;
}

export async function readGithubRepository(folder: string): Promise<string | null> {
  const run = await runTool("git", ["-C", folder, "remote", "get-url", "origin"], {
    timeoutMs: gitReadTimeoutMs,
  });
  if (run?.exitCode === 0) return githubRepositoryOf(run.stdout);
  if (run?.exitCode === noSuchRemote) return null;
  throw new Error("Git couldn't read the project's remote.");
}
