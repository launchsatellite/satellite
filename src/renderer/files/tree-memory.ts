import type { FolderListing, WorkspaceRef } from "../../shared/bridge-contract.ts";

type Listings = ReadonlyMap<string, FolderListing>;

const keptListings = 16;
const rootOnly: readonly string[] = [""];
const folders = new Map<string, readonly string[]>();
const listings = new Map<string, Listings>();

function keyOf({ projectId, workspace }: WorkspaceRef): string {
  return `${projectId}/${workspace}`;
}

export function recallFolders(workspace: WorkspaceRef): readonly string[] {
  return folders.get(keyOf(workspace)) ?? rootOnly;
}

export function rememberFolders(workspace: WorkspaceRef, open: readonly string[]): void {
  folders.set(keyOf(workspace), open);
}

export function recallListings(workspace: WorkspaceRef): Listings {
  return listings.get(keyOf(workspace)) ?? new Map();
}

export function rememberListings(workspace: WorkspaceRef, kept: Listings): void {
  const key = keyOf(workspace);
  listings.delete(key);
  listings.set(key, kept);
  const oldest = listings.keys().next().value;
  if (listings.size > keptListings && oldest !== undefined) listings.delete(oldest);
}

export function forgetTrees(isListed: (place: string) => boolean): void {
  for (const kept of [folders, listings]) {
    for (const place of kept.keys()) if (!isListed(place)) kept.delete(place);
  }
}
