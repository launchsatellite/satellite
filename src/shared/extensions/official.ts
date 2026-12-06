import { z } from "zod";

export interface OfficialExtension {
  id: string;
  name: string;
  description: string;
  repository: string;
}

export const githubRepository = z
  .string()
  .max(140)
  .regex(/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/)
  .refine((repository) => !/\/\.{1,2}$/.test(repository));
export const releaseTag = z
  .string()
  .max(100)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._/+-]*$/);

export const officialExtensions: readonly OfficialExtension[] = [
  {
    id: "satellite.notepad",
    name: "Notepad",
    description: "One markdown note per project in the rail, rendered as you type.",
    repository: "launchsatellite/satellite-notepad-extension",
  },
];

export function officialFrom(id: string, repository: string): OfficialExtension | undefined {
  return officialExtensions.find(
    (official) =>
      official.id === id && official.repository.toLowerCase() === repository.toLowerCase(),
  );
}
