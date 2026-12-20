import type { CloudCopyView, CloudView, ProjectView } from "../../shared/bridge-contract.ts";
import { deckId } from "../../shared/deck.ts";
import { deckView } from "../deck/deck-view.ts";

export interface SeenCopies {
  account: string | null;
  team: string | null;
  list: readonly CloudCopyView[];
}

export const nothingSeen: SeenCopies = { account: null, team: null, list: [] };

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
  if (copy.repository === null) return { ...deckView("~/deck"), id: copy.id };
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
    const repository = copy.repository?.toLowerCase();
    if (repository === undefined) {
      paired.set(deckId, copy);
      continue;
    }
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

export function seenAfter(seen: SeenCopies, cloud: CloudView | null): SeenCopies {
  if (cloud?.account.state !== "connected") return seen;
  const { account } = cloud.account;
  const team = cloud.account.team?.id ?? null;
  const isSame = seen.account === account && seen.team === team;
  const list = cloud.copies.read && team !== null ? cloud.copies.list : isSame ? seen.list : [];
  return isSame && seen.list === list ? seen : { account, team, list };
}

export function lastSeen(copy: CloudCopyView): CloudCopyView {
  return {
    ...copy,
    since: 0,
    sleepsAt: null,
    stopsAt: null,
    deletedAt: null,
    setup: null,
    variables: null,
    github: null,
    working: false,
    sessions: [],
    agents: [],
    step: copy.state === "on" ? null : copy.step,
  };
}

export function aloneInOrder(copies: readonly CloudCopyView[]): CloudCopyView[] {
  return copies.toSorted(
    (a, b) =>
      (a.repository ?? "").localeCompare(b.repository ?? "", "en") || (a.id < b.id ? -1 : 1),
  );
}

export function stillReads(cloud: CloudView | null | undefined): boolean {
  if (cloud == null) return cloud === undefined;
  const { account, copies } = cloud;
  if (account.state === "connected") return account.team !== null && !copies.read;
  return account.state === "reading";
}
