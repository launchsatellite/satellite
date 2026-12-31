import { inDeck } from "./deck.ts";
import { noticeName } from "./notice-name.ts";

interface NamedProject {
  id?: string;
  name: string;
  parent: string;
}

function readAs(name: string): string {
  return noticeName(name.normalize("NFC"), "");
}

export function repeatedNames(projects: readonly NamedProject[]): Set<string> {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const { id, name } of projects) {
    if (id !== undefined && inDeck(id)) continue;
    const shown = readAs(name);
    if (seen.has(shown)) repeated.add(shown);
    seen.add(shown);
  }
  return repeated;
}

export function shownParent(
  project: NamedProject,
  repeated: ReadonlySet<string>,
): string | undefined {
  return repeated.has(readAs(project.name)) && project.parent !== "" ? project.parent : undefined;
}

export function projectLabel(project: NamedProject, repeated: ReadonlySet<string>): string {
  const parent = shownParent(project, repeated);
  return parent === undefined ? project.name : `${project.name} in ${parent}`;
}

export function shownProject(project: NamedProject, repeated: ReadonlySet<string>): string {
  const name = noticeName(project.name.normalize("NFC"), "Unnamed");
  const parent = shownParent(project, repeated);
  return parent === undefined
    ? name
    : `${name} in ${noticeName(parent.normalize("NFC"), "a folder")}`;
}
