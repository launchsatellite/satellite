import type { ProjectView } from "../../shared/bridge-contract.ts";
import { deckId, deckName } from "../../shared/deck.ts";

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
