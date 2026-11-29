import { release } from "node:os";
import type { WindowsPty } from "../../shared/bridge-contract.ts";

export function windowsPty(
  platform: NodeJS.Platform = process.platform,
  version: string = release(),
): WindowsPty | null {
  if (platform !== "win32") return null;
  const buildNumber = Number(version.split(".")[2]);
  if (!Number.isSafeInteger(buildNumber) || buildNumber <= 0) return null;
  return { backend: "conpty", buildNumber };
}
