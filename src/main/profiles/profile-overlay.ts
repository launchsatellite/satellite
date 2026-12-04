import { BridgeFailure } from "../bridge/registry.ts";
import { resolveTool } from "../platform/tools.ts";
import { ghKeepsProfilesApart } from "../tools/tool-check.ts";
import { emptyOverlay, profileOverlay, type Overlay } from "./profile-environment.ts";
import type { StoredProfile } from "./profile-store.ts";

export async function overlayFor(
  profile: StoredProfile | undefined,
  tooOld?: string,
): Promise<Overlay> {
  if (profile === undefined) return emptyOverlay;
  const gh = profile.parts.gh === null ? undefined : await resolveTool("gh");
  if (tooOld !== undefined && profile.parts.gh !== null && !(await ghKeepsProfilesApart(gh))) {
    throw new BridgeFailure("refused", tooOld);
  }
  return profileOverlay(profile, gh?.args.length === 0 ? gh.file : undefined);
}
