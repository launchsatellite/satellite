import type { ProjectView } from "../../shared/bridge-contract.ts";
import { deckId, deckName, isDeck } from "../../shared/deck.ts";

export function deckView(folder: string): ProjectView {
  return {
    id: deckId,
    name: deckName,
    parent: "",
    folder,
    missing: null,
    workspaces: [
      {
        key: "main",
        name: deckName,
        branch: null,
        ahead: null,
        behind: null,
        changed: null,
        outside: false,
        inside: null,
        folder,
      },
    ],
  };
}

export function placesOf(
  projects: readonly ProjectView[] | undefined,
  deck: ProjectView | undefined,
): ProjectView[] | undefined {
  if (projects === undefined) return undefined;
  return deck === undefined ? [...projects] : [deck, ...projects];
}

export function placesWords(projectIds: Iterable<string>): string {
  const ids = new Set(projectIds);
  const inDeck = [...ids].some(isDeck);
  const repos = ids.size - (inDeck ? 1 : 0);
  const projects = repos === 1 ? "1 project" : `${String(repos)} projects`;
  if (!inDeck) return projects;
  return repos === 0 ? "the Deck" : `${projects} and the Deck`;
}
