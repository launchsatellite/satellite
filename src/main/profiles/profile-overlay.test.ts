import { describe, expect, it, vi } from "vitest";
import { ghMissingToStart, ghTooOldToSignIn, ghTooOldToStart } from "../../shared/profiles.ts";
import { BridgeFailure } from "../bridge/registry.ts";
import { resolveTool } from "../platform/tools.ts";
import { ghKeepsProfilesApart } from "../tools/tool-check.ts";
import { overlayFor } from "./profile-overlay.ts";
import type { StoredProfile } from "./profile-store.ts";

vi.mock("../platform/tools.ts", () => ({ resolveTool: vi.fn() }));
vi.mock("../tools/tool-check.ts", () => ({ ghKeepsProfilesApart: vi.fn() }));

const gh = { file: "/usr/local/bin/gh", args: [] };
const starting = { tooOld: ghTooOldToStart, missing: ghMissingToStart };

function profile(parts: Partial<StoredProfile["parts"]>): StoredProfile {
  return {
    id: "6f1c2a7e-3b4d-4c5e-9f60-000000000001",
    name: "Work",
    hue: "sky",
    parts: { claude: null, codex: null, gh: null, ...parts },
    commits: null,
  };
}

describe("overlayFor", () => {
  it("refuses a start on an own GitHub when gh can't keep profiles apart", async () => {
    vi.mocked(resolveTool).mockResolvedValue(gh);
    vi.mocked(ghKeepsProfilesApart).mockResolvedValue(false);
    const started = overlayFor(profile({ gh: "/profiles/work/gh" }), starting);
    await expect(started).rejects.toEqual(new BridgeFailure("refused", ghTooOldToStart));
    expect(ghKeepsProfilesApart).toHaveBeenCalledWith(gh);
  });

  it("starts on an own GitHub with a gh that keeps profiles apart", async () => {
    vi.mocked(resolveTool).mockResolvedValue(gh);
    vi.mocked(ghKeepsProfilesApart).mockResolvedValue(true);
    const overlay = await overlayFor(profile({ gh: "/profiles/work/gh" }), starting);
    expect(overlay.set).toEqual({ GH_CONFIG_DIR: "/profiles/work/gh" });
  });

  it("never asks gh for a profile on your setup's GitHub, or when no refusal is asked for", async () => {
    vi.mocked(ghKeepsProfilesApart).mockReset();
    vi.mocked(ghKeepsProfilesApart).mockResolvedValue(false);
    vi.mocked(resolveTool).mockResolvedValue(gh);
    const claude = await overlayFor(profile({ claude: "/profiles/work/claude" }), starting);
    expect(claude.set).toEqual({ CLAUDE_CONFIG_DIR: "/profiles/work/claude" });
    const shown = await overlayFor(profile({ gh: "/profiles/work/gh" }));
    expect(shown.set).toEqual({ GH_CONFIG_DIR: "/profiles/work/gh" });
    expect(await overlayFor(undefined, starting)).toEqual({
      set: {},
      remove: [],
      gitConfig: [],
    });
    expect(ghKeepsProfilesApart).not.toHaveBeenCalled();
  });

  it("asks for gh to be installed when it is missing, and lets a sign-in say so itself", async () => {
    vi.mocked(resolveTool).mockResolvedValue(undefined);
    const own = profile({ gh: "/profiles/work/gh" });
    await expect(overlayFor(own, starting)).rejects.toEqual(
      new BridgeFailure("refused", ghMissingToStart),
    );
    const signingIn = await overlayFor(own, { tooOld: ghTooOldToSignIn });
    expect(signingIn.set).toEqual({ GH_CONFIG_DIR: "/profiles/work/gh" });
  });
});
