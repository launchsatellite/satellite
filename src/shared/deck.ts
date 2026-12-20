import type { WorkspaceRef } from "./bridge-contract.ts";

export const deckId = "5a7e1117-de0c-4000-8000-000000000000";
export const deckName = "Deck";
export const deckRef: WorkspaceRef = { projectId: deckId, workspace: "main" };
export const deckCopyId = "5a7e1117-de0c-4000-8000-00000000c10d";
export const deckCopyRef: WorkspaceRef = { projectId: deckCopyId, workspace: "main" };

export function isDeck(projectId: string): boolean {
  return projectId === deckId;
}

export function isDeckCopy(projectId: string): boolean {
  return projectId === deckCopyId;
}

export function inDeck(projectId: string): boolean {
  return isDeck(projectId) || isDeckCopy(projectId);
}
