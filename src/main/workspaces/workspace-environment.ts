import { visibleText } from "../../shared/visible-text.ts";
import type { Overlay } from "../profiles/profile-environment.ts";

export interface WorkspacePlace {
  project: string;
  workspace: string;
}

export const workspaceVariables = {
  project: "SATELLITE_PROJECT",
  workspace: "SATELLITE_WORKSPACE",
  port: "SATELLITE_PORT",
} as const;

const nameChars = 255;

function isPlainName(name: string): boolean {
  return name !== "" && name.length <= nameChars && visibleText(name) === name;
}

export function workspaceOverlay(place: WorkspacePlace, port: number | undefined): Overlay {
  const set: Record<string, string> = {};
  if (isPlainName(place.project)) set[workspaceVariables.project] = place.project;
  if (isPlainName(place.workspace)) set[workspaceVariables.workspace] = place.workspace;
  if (port !== undefined) set[workspaceVariables.port] = String(port);
  return { set, remove: Object.values(workspaceVariables) };
}
