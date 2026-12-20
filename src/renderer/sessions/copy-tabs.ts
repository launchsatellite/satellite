import type { CloudCopyView } from "../../shared/bridge-contract.ts";

type CopySession = CloudCopyView["sessions"][number];
interface CopyTab {
  readonly terminalId: string;
  readonly workspace: { readonly projectId: string };
  readonly detached: boolean;
  readonly listed: boolean;
}
export interface TabChanges {
  readonly added: readonly { readonly copy: string; readonly session: CopySession }[];
  readonly dropped: ReadonlySet<string>;
  readonly heard: ReadonlyMap<string, CopySession>;
  readonly ended: ReadonlySet<string>;
}

function canOpen({ state, program }: CopySession): boolean {
  return state === "running" || (state === "asleep" && program !== "shell");
}

export function copyTabChanges(
  tabs: readonly CopyTab[],
  before: ReadonlySet<string>,
  copies: readonly CloudCopyView[],
  closed: ReadonlySet<string>,
): TabChanges {
  const added: { copy: string; session: CopySession }[] = [];
  const dropped = new Set<string>();
  const heard = new Map<string, CopySession>();
  const ended = new Set<string>();
  const taken = new Set(tabs.map(({ terminalId }) => terminalId));
  for (const copy of copies) {
    if (copy.state !== "on" || copy.step !== "ready") continue;
    for (const session of copy.sessions) {
      if (taken.has(session.id) || closed.has(session.id) || !canOpen(session)) continue;
      taken.add(session.id);
      added.push({ copy: copy.id, session });
    }
  }
  const byId = new Map(copies.map((copy) => [copy.id, copy]));
  for (const { terminalId, workspace, detached, listed } of tabs) {
    const copy = byId.get(workspace.projectId);
    if (copy === undefined) {
      if (before.has(workspace.projectId)) dropped.add(terminalId);
      continue;
    }
    if (copy.state === "asleep" || copy.state === "failed") {
      dropped.add(terminalId);
      continue;
    }
    if (copy.state !== "on" || copy.step !== "ready") continue;
    const session = copy.sessions.find(({ id }) => id === terminalId);
    if (session !== undefined && canOpen(session)) heard.set(terminalId, session);
    else if (detached) dropped.add(terminalId);
    else if (session !== undefined || listed) ended.add(terminalId);
  }
  return { added, dropped, heard, ended };
}
