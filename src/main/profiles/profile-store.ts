import { randomUUID } from "node:crypto";
import { chmod, mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import type { BrowserWindow } from "electron";
import { z } from "zod";
import {
  ghLogin,
  profileCommits,
  profileName,
  type BridgeRequest,
  type StoredProfileView,
} from "../../shared/bridge-contract.ts";
import { profileLimits, profileTools, type ProfileTool } from "../../shared/profiles.ts";
import { projectHues } from "../../shared/project-glyph.ts";
import { BridgeFailure } from "../bridge/registry.ts";
import { errorCode } from "../platform/file-system.ts";
import { comparablePath, isInsidePath, samePath } from "../platform/paths.ts";
import type { ProjectStore } from "../projects/project-list.ts";
import { projectLimit } from "../projects/projects-file.ts";
import {
  createJsonWriter,
  setAsideCopies,
  readJsonFile,
  type JsonReadOutcome,
} from "../state/json-file.ts";
import { copyYourSetup } from "./profile-copy.ts";
import type { YourFolders } from "./your-folders.ts";

export type StoredProfile = StoredProfileView & { ghAccount?: string };
export type ProfileDraft = BridgeRequest<"profiles.save">;
export interface StoredProfiles {
  profiles: StoredProfile[];
  used: { projectId: string; profileId: string }[];
  gone: string[];
  unsure: string[];
  notice: string | null;
}
export interface ProfileStore {
  list(): Promise<StoredProfiles>;
  profile(id: string): Promise<StoredProfile>;
  profileOf(projectId: string): Promise<StoredProfile | undefined>;
  save(draft: ProfileDraft): Promise<{
    profile: StoredProfile;
    made: ProfileTool[];
    skipped: string[];
    projects: readonly string[];
  }>;
  remove(id: string): Promise<readonly string[]>;
  chooseFolder(
    id: string,
    tool: ProfileTool,
  ): Promise<{ profile: StoredProfile; projects: readonly string[] } | undefined>;
  githubTicket(id: string, folder: string): number;
  recordGithub(
    id: string,
    folder: string,
    login: string | undefined,
    ticket: number,
  ): Promise<void>;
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
  accounts: AccountCleanup;
}
export interface AccountCleanup {
  forget(projectIds: readonly string[]): Promise<void>;
  stopReads(projectIds: readonly string[]): Promise<void>;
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
const handledLimit = 20;
const removingLimit = 20;
const folderTries = 100;
const folder = z.string().min(1).max(profileLimits.folderChars);
const storedProfile = z.strictObject({
  id: z.uuid(),
  name: profileName,
  hue: z.enum(projectHues),
  parts: z.strictObject({
    claude: folder.nullable(),
    codex: folder.nullable(),
    gh: folder.nullable(),
  }),
  commits: profileCommits.nullable(),
  ghAccount: z.string().regex(ghLogin).optional(),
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
    doubted: z.array(z.uuid()).max(projectLimit).optional(),
    handled: z.array(z.string().min(1).max(100)).max(handledLimit).optional(),
    removing: z
      .array(
        z.strictObject({
          profileId: z.uuid(),
          projects: z.array(z.uuid()).max(projectLimit),
        }),
      )
      .max(removingLimit)
      .optional(),
  })
  .refine(({ used }) => new Set(used.map(({ projectId }) => projectId)).size === used.length);
const unwritable = new Set<JsonReadOutcome["kind"]>(["not-moved", "not-read", "newer"]);
const newerSentence =
  "Your profiles were saved by a newer Satellite, so this one won't change them. Open that newer version to change a profile.";
const notSaved = "Satellite couldn't save the profile. Nothing changed.";
const removalLeft =
  "Removing a profile didn't finish. Restart Satellite, or pick a profile in Project settings.";
const removalUnfinished =
  "Satellite removed the profile but couldn't move its projects to your setup yet. Try again.";
const noProfile = "That profile is not in Satellite.";
const unreadable =
  "Satellite can't read your profiles, so it won't start this with a guess. Open Settings, Profiles.";
const gone = "This project's profile is gone. Pick one in Project settings, then start again.";
const doubt =
  "Satellite can't tell this project's profile. Pick one in Project settings, then start again.";
const projectsUnread = "Satellite can't read your projects right now. Try again in a moment.";
const unsureNotice =
  "Satellite can't tell which profile some projects use, so it won't start their tools. Pick each one's profile in its Project settings.";

function removalStopped(name: string): string {
  return `Removing ${name} didn't finish. Remove it again in Settings, Profiles, or pick a profile in Project settings.`;
}

function isReadable(kind: JsonReadOutcome["kind"]): boolean {
  return kind === "read" || kind === "missing";
}

export function noticeFor(
  files: readonly (readonly [string, JsonReadOutcome["kind"]])[],
): string | null {
  const unread = files.filter(([, kind]) => !isReadable(kind));
  if (unread.length === 0) return null;
  const names = unread.map(([file]) => file).join(" and ");
  const kinds = new Set(unread.map(([, kind]) => kind));
  const one = unread.length === 1;
  if (kinds.size > 1 && kinds.has("newer")) {
    return `Satellite can't use ${names}, so it won't start a project's tools. Restart it, or open the newer Satellite that saved one of them.`;
  }
  if (kinds.has("newer")) {
    return `Your ${names} ${one ? "was" : "were"} saved by a newer Satellite, so this one won't start a project's tools. Open that newer version.`;
  }
  if (kinds.size === 1 && kinds.has("set-aside")) {
    return `Satellite couldn't read ${names} and set ${one ? "it" : "them"} aside, so it won't start a project's tools until you restart it. Then check each project's profile.`;
  }
  return `Satellite couldn't read ${names}, so it won't start a project's tools until you restart it.`;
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
  accounts,
}: ProfileStoreOptions): ProfileStore {
  const profilesFile = join(home, "profiles.json");
  const usedFile = join(home, "project-profiles.json");
  const profilesWriter = createJsonWriter(profilesFile);
  const usedWriter = createJsonWriter(usedFile);
  let loadingProfiles: Promise<Kept<readonly StoredProfile[]>> | undefined;
  let loadingUsed: Promise<Kept<readonly Use[]>> | undefined;
  let loadingDoubt: Promise<void> | undefined;
  let profiles: readonly StoredProfile[] = [];
  let used: readonly Use[] = [];
  let usedOnDisk = true;
  let doubted = new Set<string>();
  let doubtAll = false;
  let handled: readonly string[] = [];
  let changing: Promise<unknown> = Promise.resolve();
  let choosing = false;
  let removing: ReadonlyMap<string, readonly string[]> = new Map();
  const finished = new Set<string>();
  let profilesWritten = false;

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
      usedOnDisk = outcome.kind !== "missing";
      doubted = new Set(value.doubted ?? []);
      handled = value.handled ?? [];
      removing = new Map(value.removing?.map(({ profileId, projects }) => [profileId, projects]));
      if (!isReadable(outcome.kind)) {
        console.error(`Satellite could not use project-profiles.json, ${outcome.kind}`);
      }
      return { kind: outcome.kind, value: value.used };
    });
    return (await loadingUsed).kind;
  };

  const usedFileOf = (
    next: readonly Use[],
    nextDoubted: ReadonlySet<string> = doubted,
    nextRemoving: ReadonlyMap<string, readonly string[]> = removing,
  ) => ({
    version: fileVersion,
    used: next,
    ...(nextDoubted.size > 0 ? { doubted: [...nextDoubted] } : {}),
    ...(handled.length > 0 ? { handled } : {}),
    ...(nextRemoving.size > 0
      ? {
          removing: [...nextRemoving].map(([profileId, projects]) => ({
            profileId,
            projects: [...projects],
          })),
        }
      : {}),
  });

  const recoverDoubt = async () => {
    await loadProfiles();
    const kind = await loadUsed();
    const copies = [...(await setAsideCopies(profilesFile)), ...(await setAsideCopies(usedFile))];
    const lost = kind === "missing" && profiles.length > 0;
    if (!lost && copies.every((copy) => handled.includes(copy))) return;
    let known: readonly { id: string }[];
    try {
      known = await store.list();
    } catch (error) {
      console.error("Satellite could not list the projects to doubt", error);
      doubtAll = true;
      loadingDoubt = undefined;
      return;
    }
    doubtAll = false;
    const moving = new Set([...removing.values()].flat());
    const listed = new Set(known.map(({ id }) => id));
    doubted = new Set([...doubted].filter((id) => listed.has(id)));
    for (const { id } of known) {
      if (!moving.has(id) && !used.some(({ projectId }) => projectId === id)) doubted.add(id);
    }
    handled = copies.slice(0, handledLimit);
    if (unwritable.has(kind)) return;
    try {
      await usedWriter.write(usedFileOf(used));
      usedOnDisk = true;
    } catch (error) {
      console.error("Satellite could not record the projects it can't vouch for", error);
    }
  };

  const profilesKnown = async () => profilesWritten || (await loadProfiles()) === "read";

  const resumeRemovals = async () => {
    if (doubtAll || !(await profilesKnown()) || unwritable.has(await loadUsed())) return;
    for (const id of removing.keys()) {
      if (profiles.some((kept) => kept.id === id)) continue;
      try {
        await finishRemoval(id, true);
      } catch (error) {
        console.error("Satellite could not finish removing a profile", error);
      }
    }
  };

  const loadDoubt = async () => {
    loadingDoubt ??= (async () => {
      await recoverDoubt();
      await resumeRemovals();
    })();
    await loadingDoubt;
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
    profilesWritten = true;
  };

  const writeUsed = async (
    next: readonly Use[],
    nextDoubted: Set<string> = doubted,
    nextRemoving: ReadonlyMap<string, readonly string[]> = removing,
    failure = notSaved,
  ) => {
    refuseUnwritable(await loadUsed());
    if (doubtAll) throw new BridgeFailure("refused", projectsUnread);
    try {
      await usedWriter.write(usedFileOf(next, nextDoubted, nextRemoving));
    } catch (error) {
      console.error("Satellite could not write project-profiles.json", error);
      throw new BridgeFailure("failed", failure);
    }
    used = next;
    doubted = nextDoubted;
    removing = nextRemoving;
    usedOnDisk = true;
  };

  const affectedBy = (id: string): readonly string[] => [
    ...new Set([
      ...used.filter(({ profileId }) => profileId === id).map(({ projectId }) => projectId),
      ...(removing.get(id) ?? []),
    ]),
  ];

  const changingAccounts = async <T>(
    projectIds: readonly string[],
    commit: () => Promise<T>,
    reads = true,
  ): Promise<T> => {
    const [forgot, stopped] = await Promise.allSettled([
      accounts.forget(projectIds),
      reads ? accounts.stopReads(projectIds) : undefined,
    ]);
    if (forgot.status === "rejected") throw forgot.reason;
    if (stopped.status === "rejected") throw stopped.reason;
    const done = await commit();
    if (reads) {
      await accounts.stopReads(projectIds).catch((error: unknown) => {
        console.error("Satellite could not stop a project's pull request reads", error);
      });
    }
    return done;
  };

  const finishRemoval = async (id: string, recovering = false): Promise<readonly string[]> => {
    const moved = removing.get(id) ?? [];
    await changingAccounts(
      moved,
      () =>
        writeUsed(
          used,
          new Set([...doubted].filter((projectId) => !moved.includes(projectId))),
          new Map([...removing].filter(([profileId]) => profileId !== id)),
          removalUnfinished,
        ),
      !recovering,
    );
    finished.add(id);
    return moved;
  };

  const withoutProject = (projectId: string) =>
    new Map([...removing].map(([id, moved]) => [id, moved.filter((kept) => kept !== projectId)]));

  const find = async (id: string): Promise<StoredProfile> => {
    await loadProfiles();
    const found = profiles.find((profile) => profile.id === id);
    if (found === undefined) throw new BridgeFailure("not-found", noProfile);
    return found;
  };

  const freshFolder = async (parent: string, tool: ProfileTool): Promise<string> => {
    for (let count = 1; count <= folderTries; count += 1) {
      const path = join(parent, count === 1 ? tool : `${tool}-${String(count)}`);
      try {
        await mkdir(path, { mode: 0o700 });
        return path;
      } catch (error) {
        if (errorCode(error) !== "EEXIST") throw error;
      }
    }
    throw new Error("every folder name for that part is taken");
  };

  const makeFolder = async (id: string, tool: ProfileTool): Promise<string> => {
    const parent = join(home, "profiles", id);
    try {
      await mkdir(parent, { recursive: true, mode: 0o700 });
      const path = await freshFolder(parent, tool);
      if (process.platform !== "win32") {
        await chmod(join(home, "profiles"), 0o700);
        await chmod(parent, 0o700);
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
              given: yours.claudeGiven,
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
        ...(existing?.ghAccount !== undefined && parts.gh === existing.parts.gh
          ? { ghAccount: existing.ghAccount }
          : {}),
      };
      await loadUsed();
      if (!usedOnDisk) {
        await loadDoubt();
        if (!doubtAll) await writeUsed(used);
      }
      const changes =
        existing !== undefined &&
        (profileTools.some((tool) => existing.parts[tool] !== parts[tool]) ||
          JSON.stringify(existing.commits) !== JSON.stringify(draft.commits));
      const projects = changes ? affectedBy(id) : [];
      await changingAccounts(projects, () =>
        writeProfiles(
          existing === undefined
            ? [...profiles, profile]
            : profiles.map((kept) => (kept.id === id ? profile : kept)),
        ),
      );
      return { profile, made, skipped: skipped.slice(0, 20).map(shortened), projects };
    });

  const remove = (id: string) =>
    queued(async () => {
      refuseUnwritable(await loadProfiles());
      refuseUnwritable(await loadUsed());
      await loadDoubt();
      const profile = profiles.find((kept) => kept.id === id);
      if (profile === undefined) {
        if (!removing.has(id)) {
          if (!finished.has(id)) throw new BridgeFailure("not-found", noProfile);
          return [];
        }
        if (!(await profilesKnown())) throw new BridgeFailure("refused", notSaved);
        return finishRemoval(id);
      }
      if (!removing.has(id) && removing.size >= removingLimit) {
        throw new BridgeFailure("refused", notSaved);
      }
      const known = await store.list().then(
        (projects) => new Set(projects.map((project) => project.id)),
        () => {
          throw new BridgeFailure("refused", projectsUnread);
        },
      );
      const moved = affectedBy(id).filter((projectId) => known.has(projectId));
      await changingAccounts(moved, () =>
        writeUsed(
          used.filter(({ profileId }) => profileId !== id),
          doubted,
          new Map([...removing, [id, moved]]),
        ),
      );
      try {
        await writeProfiles(profiles.filter((kept) => kept.id !== id));
      } catch (error) {
        if (error instanceof BridgeFailure) {
          throw new BridgeFailure("failed", removalStopped(profile.name));
        }
        throw error;
      }
      return finishRemoval(id);
    });

  const use = (projectId: string, profileId: string | null) =>
    queued(async () => {
      await store.project(projectId);
      if (profileId !== null) await find(profileId);
      await loadDoubt();
      if (doubtAll) throw new BridgeFailure("refused", projectsUnread);
      const others = used.filter((entry) => entry.projectId !== projectId);
      const next = profileId === null ? others : [...others, { projectId, profileId }];
      const unsettled =
        doubted.has(projectId) || [...removing.values()].some((moved) => moved.includes(projectId));
      const same = next.length === used.length && next.every((entry) => used.includes(entry));
      if (same && !unsettled) return;
      await changingAccounts([projectId], () =>
        writeUsed(
          next,
          new Set([...doubted].filter((kept) => kept !== projectId)),
          withoutProject(projectId),
        ),
      );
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
      const profile: StoredProfile = { ...current, parts: { ...current.parts, [tool]: real } };
      const before = current.parts[tool];
      const moved = before === null || comparablePath(before) !== comparablePath(real);
      if (tool === "gh" && moved) delete profile.ghAccount;
      await loadUsed();
      const projects = moved ? affectedBy(id) : [];
      await changingAccounts(projects, () =>
        writeProfiles(profiles.map((kept) => (kept.id === id ? profile : kept))),
      );
      return { profile, projects };
    });
  };

  const githubTickets = new Map<string, number>();
  const githubTicket = (id: string, folder: string) => {
    const key = JSON.stringify([id, folder]);
    const ticket = (githubTickets.get(key) ?? 0) + 1;
    githubTickets.set(key, ticket);
    return ticket;
  };
  const recordGithub = (id: string, folder: string, login: string | undefined, ticket: number) =>
    queued(async () => {
      if (githubTickets.get(JSON.stringify([id, folder])) !== ticket) return;
      const current = await find(id);
      if (current.parts.gh !== folder || current.ghAccount === login) return;
      const profile: StoredProfile = { ...current };
      if (login === undefined) delete profile.ghAccount;
      else profile.ghAccount = login;
      await writeProfiles(profiles.map((kept) => (kept.id === id ? profile : kept)));
    });

  const forgetProject = (projectId: string) =>
    queued(async () => {
      const kind = await loadUsed();
      await loadDoubt();
      const next = used.filter((entry) => entry.projectId !== projectId);
      const nextDoubted = new Set([...doubted].filter((kept) => kept !== projectId));
      const nextRemoving = withoutProject(projectId);
      const changed =
        next.length !== used.length ||
        nextDoubted.size !== doubted.size ||
        [...removing.values()].some((moved) => moved.includes(projectId));
      if (!changed || unwritable.has(kind)) return;
      try {
        await usedWriter.write(usedFileOf(next, nextDoubted, nextRemoving));
        used = next;
        doubted = nextDoubted;
        removing = nextRemoving;
      } catch (error) {
        console.error("Satellite could not forget a removed project's profile", error);
      }
    });

  return {
    async list() {
      const profilesKind = await loadProfiles();
      const usedKind = await loadUsed();
      const notices = [
        noticeFor([
          ["profiles.json", profilesKind],
          ["project-profiles.json", usedKind],
        ]),
      ];
      const readable = isReadable(profilesKind) && isReadable(usedKind);
      await loadDoubt();
      const ids = new Set(profiles.map(({ id }) => id));
      const projectIds = await store.list().then(
        (projects) => projects.map(({ id }) => id),
        () => undefined,
      );
      const known =
        projectIds !== undefined && (await store.writable()) ? new Set(projectIds) : undefined;
      const listed = used.filter(({ projectId }) => known === undefined || known.has(projectId));
      const gone = readable ? listed.filter(({ profileId }) => !ids.has(profileId)) : [];
      const withoutChoice = (projectIds ?? []).filter(
        (id) => !used.some(({ projectId }) => projectId === id),
      );
      const unsureIds = !readable
        ? []
        : doubtAll
          ? withoutChoice
          : [...new Set([...doubted, ...[...removing.values()].flat()])].filter(
              (id) => known === undefined || known.has(id),
            );
      if (unsureIds.length > 0 || (readable && doubtAll)) notices.push(unsureNotice);
      return {
        profiles: [...profiles],
        used: listed.filter(({ profileId }) => ids.has(profileId)),
        gone: gone.map(({ projectId }) => projectId),
        unsure: unsureIds,
        notice: notices.filter((notice) => notice !== null).join(" ") || null,
      };
    },
    profile: find,
    async profileOf(projectId) {
      const kinds = [await loadProfiles(), await loadUsed()];
      await loadDoubt();
      if (!kinds.every(isReadable)) throw new BridgeFailure("refused", unreadable);
      const entry = used.find((candidate) => candidate.projectId === projectId);
      if (entry === undefined) {
        const removal = [...removing].find(([, moved]) => moved.includes(projectId));
        const removed = profiles.find(({ id }) => id === removal?.[0]);
        if (removed !== undefined) {
          throw new BridgeFailure("refused", removalStopped(removed.name));
        }
        if (removal !== undefined && (await profilesKnown())) {
          throw new BridgeFailure("refused", removalLeft);
        }
        if (removal !== undefined || doubted.has(projectId) || doubtAll) {
          throw new BridgeFailure("refused", doubt);
        }
        return undefined;
      }
      const found = profiles.find(({ id }) => id === entry.profileId);
      if (found === undefined) throw new BridgeFailure("refused", gone);
      return found;
    },
    save,
    remove,
    chooseFolder: choose,
    githubTicket,
    recordGithub,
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
