import { BridgeFailure } from "../bridge/registry.ts";
import { resolveTool } from "../platform/tools.ts";
import { ghKeepsProfilesApart } from "../tools/tool-check.ts";
import { githubVouched } from "./gh-hosts.ts";
import { emptyOverlay, profileOverlay, type Overlay } from "./profile-environment.ts";
import type { StoredProfile } from "./profile-store.ts";

export interface GhRefusals {
  tooOld: string;
  missing?: string;
  signedOut?: string;
}

export async function overlayFor(
  profile: StoredProfile | undefined,
  refusals?: GhRefusals,
): Promise<Overlay> {
  if (profile === undefined) return emptyOverlay;
  const gh = profile.parts.gh === null ? undefined : await resolveTool("gh");
  const overlay = profileOverlay(profile, gh?.args.length === 0 ? gh.file : undefined);
  if (refusals !== undefined && profile.parts.gh !== null) {
    if (gh === undefined) {
      if (refusals.missing !== undefined) throw new BridgeFailure("refused", refusals.missing);
    } else if (!(await ghKeepsProfilesApart(gh))) {
      throw new BridgeFailure("refused", refusals.tooOld);
    }
    if (
      refusals.signedOut !== undefined &&
      !(await githubVouched(overlay, profile.parts.gh, profile.ghAccount))
    ) {
      throw new BridgeFailure("refused", refusals.signedOut);
    }
  }
  return overlay;
}
