import { visibleText } from "../../shared/visible-text.ts";
import { isBranchName } from "../../shared/workspace-name.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import { gitReadMs, runGit } from "./git-command.ts";

const shellSyntax = /[\s$`;|&<>()'"!{}%,=\u2018-\u201e]|^[#@\u2013-\u2015]/u;

export function isShellSafe(branch: string): boolean {
  return !shellSyntax.test(branch);
}

export function isCopyable(branch: string): boolean {
  return isBranchName(branch) && visibleText(branch) === branch && !branch.includes("\ufffd");
}

export async function branchToCopy(folder: string, signal: AbortSignal): Promise<string> {
  const run = await runGit(folder, ["branch", "--show-current"], gitReadMs, signal);
  if (run?.exitCode !== 0) {
    throw new BridgeFailure(
      "failed",
      "Satellite couldn't read the branch, so it copied nothing. Try again.",
    );
  }
  const branch = run.stdout.replace(/\n$/, "");
  if (branch === "") {
    throw new BridgeFailure("refused", "No branch is checked out here, so there is none to copy.");
  }
  if (!isCopyable(branch)) {
    throw new BridgeFailure(
      "refused",
      "This branch's name holds characters that don't show or that git doesn't allow, so Satellite copied nothing.",
    );
  }
  if (!isShellSafe(branch)) {
    throw new BridgeFailure(
      "refused",
      "This branch's name holds characters a shell can act on, so Satellite copied nothing.",
    );
  }
  return branch;
}
