import { randomUUID } from "node:crypto";
import { chmod, mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import type { BrowserWindow } from "electron";
import { z } from "zod";
import type { BridgeRequest, StoredProfileView } from "../../shared/bridge-contract.ts";
import { profileLimits, profileTools, type ProfileTool } from "../../shared/profiles.ts";
import { projectHues } from "../../shared/project-glyph.ts";
import { BridgeFailure } from "../bridge/registry.ts";
import { comparablePath, isInsidePath, samePath } from "../platform/paths.ts";
import type { ProjectStore } from "../projects/project-list.ts";
import { projectLimit } from "../projects/projects-file.ts";
import { createJsonWriter, readJsonFile, type JsonReadOutcome } from "../state/json-file.ts";
import { copyYourSetup } from "./profile-copy.ts";
import type { YourFolders } from "./your-folders.ts";

export type StoredProfile = StoredProfileView;
export type ProfileDraft = BridgeRequest<"profiles.save">;
export interface StoredProfiles {
  profiles: StoredProfile[];
  used: { projectId: string; profileId: string }[];
  notice: string | null;
}
export interface ProfileStore {
  list(): Promise<StoredProfiles>;
  profile(id: string): Promise<StoredProfile>;
  profileOf(projectId: string): Promise<StoredProfile | undefined>;
  save(
    draft: ProfileDraft,
  ): Promise<{ profile: StoredProfile; made: ProfileTool[]; skipped: string[] }>;
  remove(id: string): Promise<void>;
  chooseFolder(id: string, tool: ProfileTool): Promise<StoredProfile | undefined>;
  use(projectId: string, profileId: string | null): Promise<void>;
  forgetProject(projectId: string): Promise<void>;
  flush(): Promise<void>;
}
interface ProfileStoreOptions {
  home: string;
  store: Pick<ProjectStore, "list" | "project" | "writable">;
  chooseFolder: (window: BrowserWindow | undefined) => Promise<string | undefined>;
  window: () => BrowserWindow | undefined;
  yourFolders: () => Promise<YourFolders>;
}
interface Use {
  projectId: string;
  profileId: string;
}
interface Kept<T> {
  kind: JsonReadOutcome["kind"];
  value: T;
}

const fileVersion = 1;
const folder = z.string().min(1).max(profileLimits.folderChars);
const storedProfile = z.strictObject({
  id: z.uuid(),
  name: z.string().min(1).max(profileLimits.nameChars),
  hue: z.enum(projectHues),
  parts: z.strictObject({
    claude: folder.nullable(),
    codex: folder.nullable(),
    gh: folder.nullable(),
  }),
  commits: z
    .strictObject({
      name: z.string().min(1).max(profileLimits.commitNameChars),
      email: z.string().min(3).max(profileLimits.emailChars),
    })
    .nullable(),
});
const profilesSchema = z
  .strictObject({
    version: z.literal(fileVersion),
    profiles: z.array(storedProfile).max(profileLimits.profiles),
  })
  .refine(({ profiles }) => new Set(profiles.map(({ id }) => id)).size === profiles.length);
const usedSchema = z
  .strictObject({
    version: z.literal(fileVersion),
    used: z.array(z.strictObject({ projectId: z.uuid(), profileId: z.uuid() })).max(projectLimit),
  })
  .refine(({ used }) => new Set(used.map(({ projectId }) => projectId)).size === used.length);
const unwritable = new Set<JsonReadOutcome["kind"]>(["not-moved", "not-read", "newer"]);
const newerSentence =
  "Your profiles were saved by a newer Satellite, so this one won't change them. Open that newer version to change a profile.";
const notSaved = "Satellite couldn't save the profile. Nothing changed.";
const noProfile = "That profile is not in Satellite.";
const unreadable =
  "Satellite can't read your profiles, so it won't start this with a guess. Open Settings, Profiles.";
const gone = "This project's profile is gone. Pick one in Project settings, then start again.";

function isReadable(kind: JsonReadOutcome["kind"]): boolean {
  return kind === "read" || kind === "missing";
}

function noticeFor(kind: JsonReadOutcome["kind"], file: string): string | null {
  if (isReadable(kind)) return null;
  if (kind === "newer") {
    return `Your ${file} was saved by a newer Satellite, so this one won't start a project's tools. Open that newer version.`;
  }
  if (kind === "set-aside") {
    return `Satellite couldn't read ${file} and set it aside, so it won't start a project's tools until you restart it. Then check each project's profile.`;
  }
  return `Satellite couldn't read ${file}, so it won't start a project's tools until you restart it.`;
}

function shortened(name: string): string {
  const limit = 100;
  return name.length <= limit ? name : `…${name.slice(name.length - (limit - 1))}`;
}

function lowerName(name: string): string {
  return name.toLowerCase();
}

export function createProfileStore({
  home,
  store,
  chooseFolder,
  window,
  yourFolders,
}: ProfileStoreOptions): ProfileStore {
  const profilesFile = join(home, "profiles.json");
  const usedFile = join(home, "project-profiles.json");
  const profilesWriter = createJsonWriter(profilesFile);
  const usedWriter = createJsonWriter(usedFile);
  let loadingProfiles: Promise<Kept<readonly StoredProfile[]>> | undefined;
  let loadingUsed: Promise<Kept<readonly Use[]>> | undefined;
  let profiles: readonly StoredProfile[] = [];
  let used: readonly Use[] = [];
  let changing: Promise<unknown> = Promise.resolve();
  let choosing = false;

  const loadProfiles = async () => {
    loadingProfiles ??= readJsonFile(
      profilesFile,
      profilesSchema,
      { version: fileVersion, profiles: [] },
      fileVersion,
    ).then(({ value, outcome }) => {
      profiles = value.profiles;
      if (!isReadable(outcome.kind)) {
        console.error(`Satellite could not use profiles.json, ${outcome.kind}`);
      }
      return { kind: outcome.kind, value: value.profiles };
    });
    return (await loadingProfiles).kind;
  };

  const loadUsed = async () => {
    loadingUsed ??= readJsonFile(
      usedFile,
      usedSchema,
      { version: fileVersion, used: [] },
      fileVersion,
    ).then(({ value, outcome }) => {
      used = value.used;
      if (!isReadable(outcome.kind)) {
        console.error(`Satellite could not use project-profiles.json, ${outcome.kind}`);
      }
      return { kind: outcome.kind, value: value.used };
    });
    return (await loadingUsed).kind;
  };

  const queued = <T>(act: () => Promise<T>): Promise<T> => {
    const run = changing.then(act);
    changing = run.catch(() => undefined);
    return run;
  };

  const refuseUnwritable = (kind: JsonReadOutcome["kind"]) => {
    if (!unwritable.has(kind)) return;
    throw new BridgeFailure("refused", kind === "newer" ? newerSentence : notSaved);
  };

  const writeProfiles = async (next: readonly StoredProfile[]) => {
    refuseUnwritable(await loadProfiles());
    try {
      await profilesWriter.write({ version: fileVersion, profiles: next });
    } catch (error) {
      console.error("Satellite could not write profiles.json", error);
      throw new BridgeFailure("failed", notSaved);
    }
    profiles = next;
  };

  const writeUsed = async (next: readonly Use[]) => {
    refuseUnwritable(await loadUsed());
    try {
      await usedWriter.write({ version: fileVersion, used: next });
    } catch (error) {
      console.error("Satellite could not write project-profiles.json", error);
      throw new BridgeFailure("failed", notSaved);
    }
    used = next;
  };

  const find = async (id: string): Promise<StoredProfile> => {
    await loadProfiles();
    const found = profiles.find((profile) => profile.id === id);
    if (found === undefined) throw new BridgeFailure("not-found", noProfile);
    return found;
  };

  const makeFolder = async (id: string, tool: ProfileTool): Promise<string> => {
    const path = join(home, "profiles", id, tool);
    try {
      await mkdir(path, { recursive: true, mode: 0o700 });
      if (process.platform !== "win32") {
        await chmod(join(home, "profiles"), 0o700);
        await chmod(join(home, "profiles", id), 0o700);
        await chmod(path, 0o700);
      }
      return await realpath(path);
    } catch (error) {
      console.error("Satellite could not make a profile folder", error);
      throw new BridgeFailure("failed", notSaved);
    }
  };

  const save = (draft: ProfileDraft) =>
    queued(async () => {
      await loadProfiles();
      const existing = draft.id === null ? undefined : await find(draft.id);
      if (existing === undefined && profiles.length >= profileLimits.profiles) {
        throw new BridgeFailure(
          "refused",
          `Satellite keeps up to ${String(profileLimits.profiles)} profiles. Remove one first.`,
        );
      }
      const taken = profiles.some(
        ({ id, name }) => id !== existing?.id && lowerName(name) === lowerName(draft.name),
      );
      if (taken) {
        throw new BridgeFailure("refused", "Another profile is called that. Pick another name.");
      }
      refuseUnwritable(await loadProfiles());
      const id = existing?.id ?? randomUUID();
      const parts: Record<ProfileTool, string | null> = { claude: null, codex: null, gh: null };
      const made: ProfileTool[] = [];
      const skipped: string[] = [];
      const yours = await yourFolders();
      for (const tool of profileTools) {
        if (draft.parts[tool].choice === "same") continue;
        const kept = existing?.parts[tool] ?? null;
        if (kept === null) {
          const folder = await makeFolder(id, tool);
          parts[tool] = folder;
          made.push(tool);
          if (draft.parts[tool].copy) {
            const from = {
              folder: yours[tool],
              claudeJson: tool === "claude" ? yours.claudeJson : null,
            };
            skipped.push(...(await copyYourSetup(tool, from, folder)).skipped);
          }
        } else {
          parts[tool] = kept;
        }
      }
      const profile: StoredProfile = {
        id,
        name: draft.name,
        hue: draft.hue,
        parts,
        commits: draft.commits,
      };
      await writeProfiles(
        existing === undefined
          ? [...profiles, profile]
          : profiles.map((kept) => (kept.id === id ? profile : kept)),
      );
      return { profile, made, skipped: skipped.slice(0, 20).map(shortened) };
    });

  const remove = (id: string) =>
    queued(async () => {
      await find(id);
      refuseUnwritable(await loadUsed());
      await writeProfiles(profiles.filter((profile) => profile.id !== id));
      const rest = used.filter(({ profileId }) => profileId !== id);
      if (rest.length !== used.length) await writeUsed(rest);
    });

  const use = (projectId: string, profileId: string | null) =>
    queued(async () => {
      await store.project(projectId);
      if (profileId !== null) await find(profileId);
      await loadUsed();
      const others = used.filter((entry) => entry.projectId !== projectId);
      const next = profileId === null ? others : [...others, { projectId, profileId }];
      if (next.length === used.length && next.every((entry) => used.includes(entry))) return;
      await writeUsed(next);
    });

  const choose = async (id: string, tool: ProfileTool) => {
    await find(id);
    refuseUnwritable(await loadProfiles());
    if (choosing) throw new BridgeFailure("refused", "The folder dialog is already open.");
    choosing = true;
    let path: string | undefined;
    try {
      path = await chooseFolder(window());
    } finally {
      choosing = false;
    }
    if (path === undefined) return undefined;
    const real = await realpath(path).catch(() => undefined);
    if (real === undefined) {
      throw new BridgeFailure("refused", "Satellite couldn't open that folder. Choose another.");
    }
    const yours = await yourFolders();
    if ([yours.claude, yours.codex, yours.gh].some((own) => samePath(own, real))) {
      throw new BridgeFailure(
        "refused",
        "That's your setup's own folder. Choose Same as your setup instead.",
      );
    }
    const ownFolders = [yours.claude, yours.codex, yours.gh];
    if (ownFolders.some((own) => isInsidePath(own, real) || isInsidePath(real, own))) {
      throw new BridgeFailure(
        "refused",
        "That folder holds your setup's own sign-in. Choose an empty folder instead.",
      );
    }
    return queued(async () => {
      const current = await find(id);
      const usedBefore = profiles.some((other) =>
        profileTools.some(
          (part) =>
            !(other.id === id && part === tool) &&
            other.parts[part] !== null &&
            comparablePath(other.parts[part]) === comparablePath(real),
        ),
      );
      if (usedBefore) {
        throw new BridgeFailure(
          "refused",
          "Another profile already uses that folder. Choose another one.",
        );
      }
      const profile = { ...current, parts: { ...current.parts, [tool]: real } };
      await writeProfiles(profiles.map((kept) => (kept.id === id ? profile : kept)));
      return profile;
    });
  };

  const forgetProject = (projectId: string) =>
    queued(async () => {
      const kind = await loadUsed();
      const next = used.filter((entry) => entry.projectId !== projectId);
      if (next.length === used.length || unwritable.has(kind)) return;
      try {
        await usedWriter.write({ version: fileVersion, used: next });
        used = next;
      } catch (error) {
        console.error("Satellite could not forget a removed project's profile", error);
      }
    });

  return {
    async list() {
      const notices = [
        noticeFor(await loadProfiles(), "profiles.json"),
        noticeFor(await loadUsed(), "project-profiles.json"),
      ];
      const ids = new Set(profiles.map(({ id }) => id));
      const known = (await store.writable())
        ? new Set((await store.list()).map(({ id }) => id))
        : undefined;
      return {
        profiles: [...profiles],
        used: used.filter(
          ({ projectId, profileId }) =>
            ids.has(profileId) && (known === undefined || known.has(projectId)),
        ),
        notice: notices.filter((notice) => notice !== null).join(" ") || null,
      };
    },
    profile: find,
    async profileOf(projectId) {
      const kinds = [await loadProfiles(), await loadUsed()];
      if (!kinds.every(isReadable)) throw new BridgeFailure("refused", unreadable);
      const entry = used.find((candidate) => candidate.projectId === projectId);
      if (entry === undefined) return undefined;
      const found = profiles.find(({ id }) => id === entry.profileId);
      if (found === undefined) throw new BridgeFailure("refused", gone);
      return found;
    },
    save,
    remove,
    chooseFolder: choose,
    use,
    forgetProject,
    async flush() {
      let settled: Promise<unknown> | undefined;
      while (settled !== changing) {
        settled = changing;
        await settled;
      }
      await Promise.all([profilesWriter.flush(), usedWriter.flush()]);
    },
  };
}
