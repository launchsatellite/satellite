import type { ProjectView, WorkspaceRef } from "../../shared/bridge-contract.ts";
import { repeatedNames, shownProject } from "../../shared/project-names.ts";
import { workspaceLabel } from "../projects/use-projects.ts";

export function closingPlace(
  closing: WorkspaceRef,
  here: WorkspaceRef | undefined,
  projects: readonly ProjectView[],
): string | undefined {
  const sameRepo = here?.projectId === closing.projectId;
  if (sameRepo && here.workspace === closing.workspace) return undefined;
  const project = projects.find(({ id }) => id === closing.projectId);
  const workspace = project?.workspaces.find(({ key }) => key === closing.workspace);
  if (project === undefined || workspace === undefined) return undefined;
  const label = workspaceLabel(project, workspace);
  return sameRepo ? label : `${shownProject(project, repeatedNames(projects))} / ${label}`;
}
