import type { WorkspaceView } from "../../shared/bridge-contract.ts";

const countCap = 1_000_000;

export function counted(count: number | null): string | undefined {
  if (count === null || count <= 0) return undefined;
  return count >= countCap ? `${String(countCap)}+` : String(count);
}

export function uncommittedLabel(count: string): string {
  return count === "1" ? "1 uncommitted file" : `${count} uncommitted files`;
}

export function uncommittedWords(changed: number | null): string | undefined {
  if (changed === 0) return "No uncommitted files";
  const count = counted(changed);
  return count === undefined ? undefined : uncommittedLabel(count);
}

function aheadWords({ ahead, behind }: WorkspaceView): string | undefined {
  const count = counted(ahead);
  if (count === undefined) return undefined;
  const commits = count === "1" ? "1 commit" : `${count} commits`;
  return behind === null ? `${commits} not on a remote` : `${commits} ahead`;
}

export function worktreeWords(workspace: WorkspaceView): string {
  return [uncommittedWords(workspace.changed), aheadWords(workspace)]
    .filter((part) => part !== undefined)
    .join(", ");
}
