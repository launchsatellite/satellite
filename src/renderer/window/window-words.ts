import { visibleText } from "../../shared/visible-text.ts";
import type { ArchivedWorkspace } from "../workspaces/archive-merged-dialog.tsx";

export const terminalLinkSentence =
  "The text in the terminal points to this address. Check it before you open it.";
export const needsYouBehind = "A workspace needs you. Inbox lists it once you are back.";

export function forgotSentence(
  name: string,
  workspaces: number,
  worktrees: string | undefined,
): string {
  if (workspaces === 0) return `Satellite removed ${name}. Its folder is untouched.`;
  const counted = workspaces === 1 ? "1 workspace" : `${String(workspaces)} workspaces`;
  const kept =
    worktrees === undefined
      ? "Every folder stays where it is."
      : workspaces === 1
        ? `The workspace's folder stays in ${worktrees} in the Satellite home.`
        : `The workspaces' folders stay in ${worktrees} in the Satellite home.`;
  return `Satellite removed ${name} and its ${counted}. ${kept}`;
}

export function archivedSentence(
  name: string,
  branch: string | null,
  leftover: string | null,
): string {
  if (leftover !== null) {
    return `Satellite archived ${name}, but some files couldn't be deleted and stayed in ${leftover} in the Satellite home.`;
  }
  return branch === null
    ? `Satellite archived ${name}.`
    : `Satellite archived ${name}. The branch ${branch} stays.`;
}

export function archivedMergedSentence(
  archived: readonly ArchivedWorkspace[],
  failed: number,
): string {
  const [only] = archived;
  if (only !== undefined && archived.length === 1 && failed === 0) {
    return archivedSentence(String(only.workspace.name), only.workspace.branch, only.leftover);
  }
  const leftovers = archived.flatMap(({ leftover }) => (leftover === null ? [] : [leftover]));
  const counted =
    failed === 0
      ? `${String(archived.length)} workspaces`
      : `${String(archived.length)} of ${String(archived.length + failed)} workspaces`;
  const rest = failed === 0 ? "" : ", the dialog says why the rest stayed";
  return leftovers.length > 0
    ? `Satellite archived ${counted}${rest}, but some files couldn't be deleted and stayed in ${leftovers.join(", ")} in the Satellite home.`
    : `Satellite archived ${counted}${rest}, and their branches stay.`;
}

export function viewLinkSentence(title: string): string {
  return `${visibleText(title)} asks to open this address in your browser.`;
}
