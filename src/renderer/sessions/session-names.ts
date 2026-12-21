import type { BridgeRequest } from "../../shared/bridge-contract.ts";

export type Program = Exclude<
  BridgeRequest<"terminal.start">["program"],
  "sign-in" | "cloud-github" | "cloud-base"
>;
interface NamedSession {
  key: string;
  program: Program;
  agentName: string;
  opened: number;
  title: string | null;
  workspace: { projectId: string; workspace: string };
}

export const terminalName = "Terminal";

export function sessionNames(sessions: readonly NamedSession[]): ReadonlyMap<string, string> {
  const names = new Map<string, string>();
  const taken = new Set<string>();
  const placeOf = ({ workspace }: NamedSession) => `${workspace.projectId}/${workspace.workspace}`;
  const ordered = sessions
    .filter((tab) => tab.program !== "shell")
    .sort((one, other) => one.opened - other.opened);
  const wanted = new Set(ordered.map((tab) => `${placeOf(tab)}/${tab.title ?? tab.agentName}`));
  for (const session of ordered) {
    const place = placeOf(session);
    const base = session.title ?? session.agentName;
    let name = base;
    for (let count = 2; taken.has(`${place}/${name}`); count += 1) {
      const next = `${base} ${String(count)}`;
      if (!wanted.has(`${place}/${next}`)) name = next;
    }
    taken.add(`${place}/${name}`);
    names.set(session.key, name);
  }
  for (const { key, program } of sessions) {
    if (program === "shell") names.set(key, terminalName);
  }
  return names;
}
