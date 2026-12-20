import type { CloudCopyView, CloudView, ProjectView } from "../../shared/bridge-contract.ts";

const asleepWorkspace: ProjectView["workspaces"][number] = {
  key: "main",
  name: null,
  branch: null,
  ahead: null,
  behind: null,
  changed: null,
  outside: false,
  inside: null,
  folder: "",
};

export function cloudPlace(copy: CloudCopyView): ProjectView {
  const [owner = "", name = ""] = copy.repository.split("/");
  const main = copy.workspaces.find(({ key }) => key === "main") ?? asleepWorkspace;
  const seen = new Set(["main"]);
  const others = copy.workspaces
    .filter(({ key }) => !seen.has(key) && seen.add(key))
    .map((workspace) => ({ ...workspace, outside: true }));
  return {
    id: copy.id,
    name,
    parent: owner,
    folder: `~/projects/${name}`,
    missing: null,
    workspaces: [main, ...others],
  };
}

export function copiesOfProjects(
  copies: readonly CloudCopyView[],
  repositories: ReadonlyMap<string, string>,
): { paired: Map<string, CloudCopyView>; alone: CloudCopyView[] } {
  const paired = new Map<string, CloudCopyView>();
  const alone: CloudCopyView[] = [];
  for (const copy of copies) {
    const repository = copy.repository.toLowerCase();
    const project = [...repositories].find(
      ([id, remote]) => remote.toLowerCase() === repository && !paired.has(id),
    );
    if (project === undefined) alone.push(copy);
    else paired.set(project[0], copy);
  }
  return { paired, alone };
}

export function isSignedOut(cloud: CloudView | null): boolean {
  const state = cloud?.account.state;
  return state === "signed-out" || state === "signing-in";
}

export function lastSeen(copy: CloudCopyView): CloudCopyView {
  return {
    ...copy,
    since: 0,
    sleepsAt: null,
    stopsAt: null,
    working: false,
    sessions: [],
    agents: [],
    step: copy.state === "on" ? null : copy.step,
  };
}

export function aloneInOrder(copies: readonly CloudCopyView[]): CloudCopyView[] {
  return copies.toSorted(
    (a, b) => a.repository.localeCompare(b.repository, "en") || (a.id < b.id ? -1 : 1),
  );
}

export function stillReads(cloud: CloudView | null | undefined): boolean {
  if (cloud == null) return cloud === undefined;
  const { account, copies } = cloud;
  if (account.state === "connected") return account.team !== null && !copies.read;
  return account.state === "reading";
}
