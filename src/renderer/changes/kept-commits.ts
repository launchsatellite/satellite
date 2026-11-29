import type { BridgeResult, ChangesList } from "../../shared/bridge-contract.ts";

export interface KeptCommits {
  list: ChangesList["commits"];
  base: string | null;
  branch: string | null;
  stale: boolean;
}

export function commitsAfter(
  current: KeptCommits | undefined,
  result: BridgeResult<ChangesList>,
): KeptCommits | undefined {
  const last = current?.list?.entries.length ? current.list : null;
  if (!result.ok) return current && { ...current, list: last, stale: last !== null };
  const { branch, base, commits, changes } = result.value;
  const none = changes.kind === "unavailable" && changes.reason === "no-commits";
  const elsewhere = branch !== null && branch !== current?.branch;
  if (commits !== null || none || elsewhere || current === undefined || last === null) {
    return { list: commits, base, branch, stale: false };
  }
  return { ...current, stale: true };
}
