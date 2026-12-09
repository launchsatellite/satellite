import type { WorkspaceRef } from "./bridge-contract.ts";

export const deckId = "5a7e1117-de0c-4000-8000-000000000000";
export const deckName = "Deck";
export const deckRef: WorkspaceRef = { projectId: deckId, workspace: "main" };

export function isDeck(projectId: string): boolean {
  return projectId === deckId;
}
