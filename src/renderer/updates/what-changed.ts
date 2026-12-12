import { updateVersion } from "../../shared/bridge-contract.ts";
import { releaseAddress } from "./use-updates.ts";

export const seeWhatChanged = "See what changed";

function numbersOf(version: string): number[] {
  return (version.split("-", 1)[0] ?? "").split(".").map(Number);
}

function isNewer(version: string, than: string): boolean {
  const older = numbersOf(than);
  for (const [at, part] of numbersOf(version).entries()) {
    const other = older[at] ?? 0;
    if (part !== other) return part > other;
  }
  return false;
}

export function afterUpdate(
  seen: string | null,
  running: string,
): { record: boolean; announce: boolean } {
  if (!updateVersion.safeParse(running).success || seen === running) {
    return { record: false, announce: false };
  }
  return { record: true, announce: seen !== null && isNewer(running, seen) };
}

export function updatedSentence(version: string): string {
  return `Satellite updated to ${version}.`;
}

export function releasePage(version: string): { address: string; description: string } | null {
  if (!updateVersion.safeParse(version).success) return null;
  return {
    address: releaseAddress(version),
    description: `The release notes of Satellite ${version}.`,
  };
}
