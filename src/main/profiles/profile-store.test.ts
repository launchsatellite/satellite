import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rmdir,
  stat,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import type { StoredProject } from "../projects/projects-file.ts";
import { bridgeRequests } from "../../shared/bridge-contract.ts";
import { createProfileStore, noticeFor, type ProfileDraft } from "./profile-store.ts";

const held: {
  gate: Promise<undefined> | undefined;
  entered: (() => void) | undefined;
  refuse: ((value: object) => boolean) | undefined;
} = {
  gate: undefined,
  entered: undefined,
  refuse: undefined,
};

vi.mock(import("../state/json-file.ts"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    createJsonWriter: (file: string) => {
      const writer = actual.createJsonWriter(file);
      return {
        async write(value: unknown) {
          if (file.endsWith("project-profiles.json") && held.gate !== undefined) {
            held.entered?.();
            await held.gate;
          }
          if (
            file.endsWith("project-profiles.json") &&
            typeof value === "object" &&
            value !== null &&
            held.refuse?.(value) === true
          ) {
            throw new Error("disk full");
          }
          await writer.write(value);
        },
        flush: () => writer.flush(),
      };
    },
  };
});

const alphaId = "6f1c2a7e-3b4d-4c5e-9f60-000000000001";
const betaId = "6f1c2a7e-3b4d-4c5e-9f60-000000000002";
const gammaId = "6f1c2a7e-3b4d-4c5e-9f60-000000000003";
const unknownId = "6f1c2a7e-3b4d-4c5e-9f60-0000000000ff";
const own = { choice: "own", copy: false } as const;
const same = { choice: "same", copy: false } as const;

function draft(name: string, overrides: Partial<ProfileDraft> = {}): ProfileDraft {
  return {
    id: null,
    name,
    hue: "sky",
    parts: { claude: own, codex: same },
    ...overrides,
  };
}

async function setUp() {
  const home = await realpath(await mkdtemp(join(tmpdir(), "satellite profiles ")));
  const setup = join(home, "setup");
  for (const tool of ["claude", "codex"]) await mkdir(join(setup, tool), { recursive: true });
  const projects: StoredProject[] = [
    { id: alphaId, path: join(home, "code", "alpha"), workspaces: [] },
    { id: betaId, path: join(home, "code", "beta"), workspaces: [] },
  ];
  const picked: { path: string | undefined } = { path: undefined };
  const listing = { failures: 0, unread: false, damaged: false };
  const cleaned: { forgot: string[][]; fail: boolean } = { forgot: [], fail: false };
  const create = () =>
    createProfileStore({
      home,
      store: {
        list: () => {
          if (listing.unread) return Promise.resolve([]);
          if (listing.failures === 0) return Promise.resolve(projects);
          listing.failures -= 1;
          return Promise.reject(new Error("projects.json unread"));
        },
        writable: () => Promise.resolve(!listing.unread),
        project: (id) => {
          const found = projects.find((project) => project.id === id);
          return found === undefined
            ? Promise.reject(new BridgeFailure("not-found", "That project is not in Satellite."))
            : Promise.resolve(found);
        },
      },
      knownIds: () =>
        Promise.resolve(
          listing.unread || listing.damaged ? undefined : new Set(projects.map(({ id }) => id)),
        ),
      chooseFolder: () => Promise.resolve(picked.path),
      window: () => undefined,
      yourFolders: () =>
        Promise.resolve({
          claude: join(setup, "claude"),
          codex: join(setup, "codex"),
          claudeJson: join(setup, ".claude.json"),
          claudeGiven: join(setup, "claude"),
          console: join(setup, "config", "anthropic"),
        }),
      forgetSessions: (ids) => {
        if (cleaned.fail) return Promise.reject(new BridgeFailure("failed", "Not forgotten."));
        cleaned.forgot.push([...ids]);
        return Promise.resolve();
      },
    });
  return { home, setup, picked, create, projects, listing, cleaned };
}

async function refusal(run: Promise<unknown>): Promise<string> {
  const error: unknown = await run.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(BridgeFailure);
  return error instanceof BridgeFailure ? error.message : "";
}

const unreadable =
  "Satellite can't read your profiles, so it won't start this with a guess. Open Settings, Profiles.";
const notSaved = "Satellite couldn't save the profile. Nothing changed.";
const removingWork =
  "Removing Work didn't finish. Remove it again in Settings, Profiles, or pick a profile in Project settings.";
const removalLeft =
  "Removing a profile didn't finish. Restart Satellite, or pick a profile in Project settings.";
const removingClient =
  "Removing Client didn't finish. Remove it again in Settings, Profiles, or pick a profile in Project settings.";
const projectsUnread = "Satellite can't read your projects right now. Try again in a moment.";
const doubt =
  "Satellite can't tell this project's profile. Pick one in Project settings, then start again.";

describe("profile store", () => {
  it("saves a profile and reads it back after a restart", async () => {
    const { create } = await setUp();
    const first = create();
    const { profile } = await first.save(draft("Work"));
    await first.flush();
    const { profiles, notice } = await create().list();
    expect(notice).toBeNull();
    expect(profiles).toEqual([profile]);
  });

  it("makes each own folder in profiles/<id>/<tool> with mode 0700 and stores its real path", async () => {
    const { home, create } = await setUp();
    const store = create();
    const { profile, made } = await store.save(
      draft("Work", { parts: { claude: own, codex: own } }),
    );
    expect(made).toEqual(["claude", "codex"]);
    expect(profile.parts).toEqual({
      claude: join(home, "profiles", profile.id, "claude"),
      codex: join(home, "profiles", profile.id, "codex"),
    });
    for (const folder of [profile.parts.claude, profile.parts.codex]) {
      const info = await stat(folder ?? "");
      expect(info.isDirectory()).toBe(true);
      if (process.platform !== "win32") expect(info.mode & 0o777).toBe(0o700);
    }
  });

  it("keeps an own folder when the part stays own", async () => {
    const { create } = await setUp();
    const store = create();
    const { profile } = await store.save(draft("Work"));
    const again = await store.save(draft("Work", { id: profile.id, hue: "rose" }));
    expect(again.made).toEqual([]);
    expect(again.profile.parts.claude).toBe(profile.parts.claude);
    expect(again.profile.hue).toBe("rose");
  });

  it("forgets the folder when the part goes back to same but leaves it on disk", async () => {
    const { home, create } = await setUp();
    const store = create();
    const { profile } = await store.save(draft("Work"));
    const back = await store.save(
      draft("Work", { id: profile.id, parts: { claude: same, codex: same } }),
    );
    expect(back.profile.parts.claude).toBeNull();
    expect(await readdir(join(home, "profiles", profile.id))).toEqual(["claude"]);
  });

  it("makes a fresh folder when a part goes own again, never the one it left", async () => {
    const { home, create } = await setUp();
    const store = create();
    const { profile } = await store.save(draft("Work"));
    await writeFile(join(profile.parts.claude ?? "", "old-login"), "x");
    await store.save(draft("Work", { id: profile.id, parts: { claude: same, codex: same } }));
    const again = await store.save(draft("Work", { id: profile.id }));
    expect(again.profile.parts.claude).toBe(
      await realpath(join(home, "profiles", profile.id, "claude-2")),
    );
    expect(await readdir(again.profile.parts.claude ?? "")).toEqual([]);
  });

  it("refuses an eleventh profile", async () => {
    const { create } = await setUp();
    const store = create();
    for (let index = 0; index < 10; index += 1) await store.save(draft(`Profile ${String(index)}`));
    expect(await refusal(store.save(draft("One more")))).toBe(
      "Satellite keeps up to 10 profiles. Remove one first.",
    );
  });

  it("refuses a name another profile has in other case", async () => {
    const { create } = await setUp();
    const store = create();
    const { profile } = await store.save(draft("Work"));
    expect(await refusal(store.save(draft("wORK")))).toBe(
      "Another profile is called that. Pick another name.",
    );
    await store.save(draft("WORK", { id: profile.id }));
  });

  it("refuses a chosen folder that is your setup's, or links to it", async () => {
    const { home, setup, picked, create } = await setUp();
    const store = create();
    const { profile } = await store.save(draft("Work"));
    const sentence = "That's your setup's own folder. Choose Same as your setup instead.";
    picked.path = join(setup, "codex");
    expect(await refusal(store.chooseFolder(profile.id, "codex"))).toBe(sentence);
    await symlink(join(setup, "codex"), join(home, "alias"), "junction");
    picked.path = join(home, "alias");
    expect(await refusal(store.chooseFolder(profile.id, "codex"))).toBe(sentence);
  });

  it("refuses a chosen folder inside or around your setup's folders", async () => {
    const { home, setup, picked, create } = await setUp();
    const store = create();
    const { profile } = await store.save(draft("Work"));
    const sentence = "That folder holds your setup's own sign-in. Choose an empty folder instead.";
    await mkdir(join(setup, "claude", "inner"));
    picked.path = join(setup, "claude", "inner");
    expect(await refusal(store.chooseFolder(profile.id, "codex"))).toBe(sentence);
    picked.path = home;
    expect(await refusal(store.chooseFolder(profile.id, "codex"))).toBe(sentence);
    await mkdir(join(setup, "config"));
    picked.path = join(setup, "config");
    expect(await refusal(store.chooseFolder(profile.id, "claude"))).toBe(sentence);
  });

  it("refuses a chosen folder another profile already uses", async () => {
    const { home, picked, create } = await setUp();
    const store = create();
    const first = await store.save(draft("Work"));
    const second = await store.save(draft("Home"));
    picked.path = first.profile.parts.claude ?? "";
    expect(await refusal(store.chooseFolder(second.profile.id, "codex"))).toBe(
      "Another profile already uses that folder. Choose another one.",
    );
    await mkdir(join(home, "fresh"));
    picked.path = join(home, "fresh");
    expect((await store.chooseFolder(second.profile.id, "codex"))?.profile.parts.codex).toBe(
      join(home, "fresh"),
    );
  });

  it("copies your setup only into a folder made now", async () => {
    const { setup, create } = await setUp();
    await writeFile(join(setup, "claude", "CLAUDE.md"), "mine");
    const store = create();
    const copy = { choice: "own", copy: true } as const;
    const { profile } = await store.save(draft("Work", { parts: { claude: copy, codex: same } }));
    const target = join(profile.parts.claude ?? "", "CLAUDE.md");
    expect(await readFile(target, "utf8")).toBe("mine");
    await writeFile(target, "changed");
    await store.save(draft("Work", { id: profile.id, parts: { claude: copy, codex: same } }));
    expect(await readFile(target, "utf8")).toBe("changed");
  });

  it("waits in flush for a profile that still copies your setup, so a quit keeps it", async () => {
    const { setup, create } = await setUp();
    await writeFile(join(setup, "claude", "CLAUDE.md"), "mine");
    const store = create();
    const copy = { choice: "own", copy: true } as const;
    const saving = store.save(draft("Work", { parts: { claude: copy, codex: same } }));
    await store.flush();
    const { profiles } = await create().list();
    expect(profiles.map(({ name }) => name)).toEqual(["Work"]);
    await saving;
  });

  it("keeps the other projects' choices when the project list was missing or set aside", async () => {
    const { projects, listing, create } = await setUp();
    const store = create();
    const { profile } = await store.save(draft("Work"));
    await store.use(alphaId, profile.id);
    const alpha = projects.splice(0, 1);
    listing.damaged = true;
    await create().use(betaId, profile.id);
    projects.push(...alpha);
    listing.damaged = false;
    expect((await create().profileOf(alphaId))?.id).toBe(profile.id);
  });

  it.each(["missing", "set aside"])(
    "never runs a project as your setup once a damaged project list is back, with its choice %s",
    async (choice) => {
      const { home, projects, listing, create } = await setUp();
      const first = create();
      const { profile } = await first.save(draft("Work"));
      await first.use(alphaId, profile.id);
      await first.flush();
      const usedFile = join(home, "project-profiles.json");
      if (choice === "missing") await unlink(usedFile);
      else await writeFile(usedFile, "{ not json");
      const kept = projects.splice(0);
      projects.push({ id: gammaId, path: join(home, "code", "gamma"), workspaces: [] });
      listing.damaged = true;
      const damagedRun = create();
      await damagedRun.list();
      await damagedRun.use(gammaId, profile.id);
      await damagedRun.flush();
      await create().list();
      projects.push(...kept);
      listing.damaged = false;
      const store = create();
      expect(await refusal(store.profileOf(alphaId))).toBe(doubt);
      expect(await store.profileOf(gammaId)).toEqual(profile);
      await store.use(alphaId, null);
      await store.use(betaId, null);
      await store.flush();
      const settled = create();
      expect(await settled.profileOf(alphaId)).toBeUndefined();
      expect((await settled.list()).unsure).toEqual([]);
    },
  );

  it("keeps saved doubts while the project list is damaged", async () => {
    const { home, projects, listing, create } = await setUp();
    const first = create();
    await first.save(draft("Work"));
    await first.flush();
    await unlink(join(home, "project-profiles.json"));
    await create().list();
    await writeFile(join(home, "profiles.unreadable-1.json"), "{ not json");
    const kept = projects.splice(0);
    listing.damaged = true;
    const damagedRun = create();
    await damagedRun.save(draft("Home"));
    await damagedRun.forgetProject(gammaId);
    await damagedRun.flush();
    projects.push(...kept);
    listing.damaged = false;
    expect(await refusal(create().profileOf(alphaId))).toBe(doubt);
  });

  it("doubts nobody on a first run, where no project list was ever saved", async () => {
    const { listing, create } = await setUp();
    listing.damaged = true;
    const store = create();
    const { profile } = await store.save(draft("Work"));
    await store.use(alphaId, profile.id);
    await store.flush();
    listing.damaged = false;
    const next = create();
    expect(await next.profileOf(alphaId)).toEqual(profile);
    expect(await next.profileOf(betaId)).toBeUndefined();
    expect(await next.list()).toMatchObject({ unsure: [], notice: null });
  });

  it("removing a profile while the project list is damaged forgets the sessions of every project on it", async () => {
    const { projects, listing, cleaned, create } = await setUp();
    const first = create();
    const { profile } = await first.save(draft("Work"));
    await first.use(alphaId, profile.id);
    await first.flush();
    projects.splice(0);
    listing.damaged = true;
    cleaned.forgot = [];
    expect(await create().remove(profile.id)).toEqual([alphaId]);
    expect(cleaned.forgot.flat()).toContain(alphaId);
  });

  it("shortens a long skipped name from the front", async () => {
    const { setup, create } = await setUp();
    const deep = join(setup, "claude", "plugins", "p".repeat(60), "q".repeat(60));
    await mkdir(deep, { recursive: true });
    await writeFile(join(deep, "auth.json"), "secret");
    const copy = { choice: "own", copy: true } as const;
    const { skipped } = await create().save(
      draft("Work", { parts: { claude: copy, codex: same } }),
    );
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toHaveLength(100);
    expect(skipped[0]?.startsWith("…")).toBe(true);
    expect(skipped[0]?.endsWith("/auth.json")).toBe(true);
  });

  it("saves a chosen folder at once with its real path, and cancel changes nothing", async () => {
    const { home, picked, create } = await setUp();
    const store = create();
    const { profile } = await store.save(draft("Work"));
    expect(await store.chooseFolder(profile.id, "codex")).toBeUndefined();
    await mkdir(join(home, "mine"));
    picked.path = join(home, "mine");
    const chosen = await store.chooseFolder(profile.id, "codex");
    expect(chosen?.profile.parts.codex).toBe(join(home, "mine"));
    await store.flush();
    expect((await create().profile(profile.id)).parts.codex).toBe(join(home, "mine"));
  });

  it("use and profileOf round trip, and use(null) removes the entry", async () => {
    const { create } = await setUp();
    const store = create();
    const { profile } = await store.save(draft("Work"));
    expect(await store.profileOf(alphaId)).toBeUndefined();
    await store.use(alphaId, profile.id);
    expect(await store.profileOf(alphaId)).toEqual(profile);
    expect((await store.list()).used).toEqual([{ projectId: alphaId, profileId: profile.id }]);
    await store.use(alphaId, null);
    expect(await store.profileOf(alphaId)).toBeUndefined();
    expect((await store.list()).used).toEqual([]);
    expect(await refusal(store.use(unknownId, profile.id))).toBe(
      "That project is not in Satellite.",
    );
    expect(await refusal(store.use(alphaId, unknownId))).toBe("That profile is not in Satellite.");
  });

  it("remove moves its projects back to your setup and keeps its folders", async () => {
    const { home, create } = await setUp();
    const store = create();
    const { profile } = await store.save(draft("Work"));
    await store.use(alphaId, profile.id);
    await store.use(betaId, profile.id);
    await store.remove(profile.id);
    await store.flush();
    const restarted = create();
    expect(await restarted.list()).toEqual({
      profiles: [],
      used: [],
      gone: [],
      unsure: [],
      notice: null,
    });
    expect(await restarted.profileOf(alphaId)).toBeUndefined();
    expect(await readdir(join(home, "profiles", profile.id))).toEqual(["claude"]);
  });

  it("an edit forgets exactly the projects on the profile, and a failed forget never blocks it", async () => {
    const { home, picked, create, cleaned } = await setUp();
    const store = create();
    const work = (await store.save(draft("Work"))).profile;
    const client = (await store.save(draft("Client"))).profile;
    await store.use(alphaId, work.id);
    await store.use(betaId, work.id);
    await store.use(alphaId, client.id);
    const edit = { ...draft("Work"), id: work.id };
    expect((await store.save({ ...edit, hue: "teal" })).projects).toEqual([]);
    cleaned.forgot.length = 0;
    const codexToo = { ...edit, parts: { claude: own, codex: own } };
    expect((await store.save(codexToo)).projects).toEqual([betaId]);
    expect(cleaned.forgot).toEqual([[betaId]]);
    await mkdir(join(home, "mine"));
    picked.path = join(home, "mine");
    cleaned.fail = true;
    const logged = vi.spyOn(console, "error").mockReturnValue(undefined);
    expect((await store.chooseFolder(work.id, "codex"))?.projects).toEqual([betaId]);
    logged.mockRestore();
    cleaned.fail = false;
    expect((await store.profile(work.id)).parts.codex).toBe(join(home, "mine"));
    expect((await store.chooseFolder(work.id, "codex"))?.projects).toEqual([]);
    expect(await store.profileOf(alphaId)).toEqual(client);
  });

  it("picking the profile a project already has changes nothing, even after a restart", async () => {
    const { create, cleaned } = await setUp();
    const store = create();
    const { profile } = await store.save(draft("Work"));
    await store.use(alphaId, profile.id);
    await store.flush();
    cleaned.forgot.length = 0;
    const restarted = create();
    await restarted.use(alphaId, profile.id);
    await restarted.use(betaId, null);
    expect(cleaned.forgot).toEqual([]);
  });

  it("a pick drops entries of projects no longer listed", async () => {
    const { home, create, projects } = await setUp();
    const store = create();
    const { profile } = await store.save(draft("Work"));
    await store.use(alphaId, profile.id);
    projects.splice(
      projects.findIndex(({ id }) => id === alphaId),
      1,
    );
    await store.use(betaId, profile.id);
    await store.flush();
    const file: unknown = JSON.parse(await readFile(join(home, "project-profiles.json"), "utf8"));
    expect(file).toEqual({ version: 1, used: [{ projectId: betaId, profileId: profile.id }] });
  });

  it("forgetProject drops the project's entry", async () => {
    const { create } = await setUp();
    const store = create();
    const { profile } = await store.save(draft("Work"));
    await store.use(alphaId, profile.id);
    await store.use(betaId, profile.id);
    await store.forgetProject(alphaId);
    expect((await store.list()).used).toEqual([{ projectId: betaId, profileId: profile.id }]);
  });

  it("a corrupt profiles.json is set aside and no project reads as your setup", async () => {
    const { home, create } = await setUp();
    const first = create();
    const { profile } = await first.save(draft("Work"));
    await first.use(alphaId, profile.id);
    await first.flush();
    await writeFile(join(home, "profiles.json"), "{ not json");
    const store = create();
    const listed = await store.list();
    expect(listed.profiles).toEqual([]);
    expect(listed.used).toEqual([]);
    expect(listed.notice).toMatch(/^Satellite couldn't read profiles\.json and set it aside/);
    expect(await refusal(store.profileOf(alphaId))).toBe(unreadable);
    expect(await refusal(store.profileOf(betaId))).toBe(unreadable);
    expect((await readdir(home)).some((name) => name.startsWith("profiles.unreadable-"))).toBe(
      true,
    );
  });

  it("sets aside a hand-edited profiles.json the page couldn't show", async () => {
    const { home, create } = await setUp();
    const stored = (name: string, parts: unknown) =>
      JSON.stringify({ version: 1, profiles: [{ id: alphaId, name, hue: "sky", parts }] });
    for (const text of [
      stored("Work\u0007", { claude: null, codex: null }),
      stored("Work", { claude: null, codex: null, gh: null }),
    ]) {
      await writeFile(join(home, "profiles.json"), text);
      expect((await create().list()).notice).toMatch(/set it aside/);
    }
  });

  it("a newer version is never written and save is refused with a sentence", async () => {
    const { home, create } = await setUp();
    const newer = JSON.stringify({ version: 2, profiles: [] });
    await writeFile(join(home, "profiles.json"), newer);
    const store = create();
    expect((await store.list()).notice).not.toBeNull();
    expect(await refusal(store.save(draft("Work")))).toMatch(/newer Satellite/);
    await store.flush();
    expect(await readFile(join(home, "profiles.json"), "utf8")).toBe(newer);
  });

  it("a set aside project-profiles.json makes profileOf refuse for every project", async () => {
    const { home, create } = await setUp();
    const first = create();
    const { profile } = await first.save(draft("Work"));
    await first.use(alphaId, profile.id);
    await first.flush();
    await writeFile(join(home, "project-profiles.json"), "{ not json");
    const store = create();
    expect(await refusal(store.profileOf(alphaId))).toBe(unreadable);
    expect(await refusal(store.profileOf(betaId))).toBe(unreadable);
    expect((await store.list()).notice).toMatch(
      /^Satellite couldn't read project-profiles\.json and set it aside/,
    );
  });

  it("a newer project-profiles.json makes profileOf refuse and is never written", async () => {
    const { home, create } = await setUp();
    const newer = JSON.stringify({ version: 2, used: [] });
    await writeFile(join(home, "project-profiles.json"), newer);
    const store = create();
    expect(await refusal(store.profileOf(alphaId))).toBe(unreadable);
    expect((await store.list()).notice).toMatch(
      /^Your project-profiles\.json was saved by a newer/,
    );
    await store.flush();
    expect(await readFile(join(home, "project-profiles.json"), "utf8")).toBe(newer);
  });

  it("a project whose recorded profile is gone makes profileOf refuse", async () => {
    const { home, create } = await setUp();
    await writeFile(
      join(home, "project-profiles.json"),
      JSON.stringify({ version: 1, used: [{ projectId: alphaId, profileId: unknownId }] }),
    );
    const store = create();
    expect(await refusal(store.profileOf(alphaId))).toBe(
      "This project's profile is gone. Pick one in Project settings, then start again.",
    );
    expect(await store.profileOf(betaId)).toBeUndefined();
  });

  it("lists a project whose profile is gone, and picking your setup puts it back", async () => {
    const { home, create } = await setUp();
    await writeFile(
      join(home, "project-profiles.json"),
      JSON.stringify({ version: 1, used: [{ projectId: alphaId, profileId: unknownId }] }),
    );
    const store = create();
    expect(await store.list()).toMatchObject({ profiles: [], used: [], gone: [alphaId] });
    await store.use(alphaId, null);
    expect(await store.profileOf(alphaId)).toBeUndefined();
    expect((await store.list()).gone).toEqual([]);
  });

  it("writes project-profiles.json with the first profile", async () => {
    const { home, create } = await setUp();
    const store = create();
    await store.save(draft("Work"));
    await store.flush();
    expect(JSON.parse(await readFile(join(home, "project-profiles.json"), "utf8"))).toEqual({
      version: 1,
      used: [],
    });
  });

  it("a missing project-profiles.json beside a profile doubts every project until each is picked", async () => {
    const { home, create, projects } = await setUp();
    const first = create();
    const { profile } = await first.save(draft("Work"));
    await first.flush();
    await unlink(join(home, "project-profiles.json"));
    const store = create();
    expect(await refusal(store.profileOf(alphaId))).toBe(doubt);
    expect(await refusal(store.profileOf(betaId))).toBe(doubt);
    const listed = await store.list();
    expect(listed.unsure).toEqual([alphaId, betaId]);
    expect(listed.notice).toMatch(/^Satellite can't tell which profile some projects use/);
    await store.use(alphaId, null);
    expect(await store.profileOf(alphaId)).toBeUndefined();
    await store.flush();
    const restarted = create();
    expect(await restarted.profileOf(alphaId)).toBeUndefined();
    expect(await refusal(restarted.profileOf(betaId))).toBe(doubt);
    projects.push({ id: gammaId, path: join(home, "code", "gamma"), workspaces: [] });
    expect(await restarted.profileOf(gammaId)).toBeUndefined();
    await restarted.use(betaId, profile.id);
    await restarted.flush();
    const file: unknown = JSON.parse(await readFile(join(home, "project-profiles.json"), "utf8"));
    expect(file).toEqual({ version: 1, used: [{ projectId: betaId, profileId: profile.id }] });
    const again = create();
    expect(await again.profileOf(betaId)).toEqual(profile);
    expect(await again.list()).toMatchObject({ unsure: [], notice: null });
  });

  it("after a profiles.json was set aside, its copy doubts projects once and never again", async () => {
    const { home, create, projects } = await setUp();
    const first = create();
    const { profile } = await first.save(draft("Work"));
    await first.use(alphaId, profile.id);
    await first.flush();
    await writeFile(join(home, "profiles.json"), "{ not json");
    const asideRun = create();
    expect(await refusal(asideRun.profileOf(betaId))).toBe(unreadable);
    await asideRun.flush();
    projects.push({ id: gammaId, path: join(home, "code", "gamma"), workspaces: [] });
    const store = create();
    expect(await refusal(store.profileOf(alphaId))).toBe(
      "This project's profile is gone. Pick one in Project settings, then start again.",
    );
    expect(await refusal(store.profileOf(betaId))).toBe(doubt);
    expect(await store.profileOf(gammaId)).toBeUndefined();
    expect(await store.list()).toMatchObject({ gone: [alphaId], unsure: [betaId] });
    await store.use(betaId, null);
    await store.use(alphaId, null);
    await store.flush();
    expect((await readdir(home)).some((name) => name.startsWith("profiles.unreadable-"))).toBe(
      true,
    );
    const later = create();
    expect(await later.profileOf(betaId)).toBeUndefined();
    expect(await later.profileOf(alphaId)).toBeUndefined();
    expect((await later.list()).unsure).toEqual([]);
  });

  it("doubts every project without recording anything while the project list can't be read", async () => {
    const { home, create, listing } = await setUp();
    const first = create();
    await first.save(draft("Work"));
    await first.flush();
    await unlink(join(home, "project-profiles.json"));
    listing.failures = 2;
    const store = create();
    expect(await refusal(store.profileOf(alphaId))).toBe(doubt);
    await store.flush();
    expect((await readdir(home)).includes("project-profiles.json")).toBe(false);
    expect(await store.list()).toMatchObject({ unsure: [alphaId, betaId] });
    expect(listing.failures).toBe(0);
    expect(await refusal(store.profileOf(betaId))).toBe(doubt);
    await store.flush();
    const file: unknown = JSON.parse(await readFile(join(home, "project-profiles.json"), "utf8"));
    expect(file).toEqual({ version: 1, used: [], doubted: [alphaId, betaId] });
  });

  it("an unreadable projects.json is never taken as no projects, so the doubt waits for it", async () => {
    const { home, create, listing } = await setUp();
    const first = create();
    await first.save(draft("Work"));
    await first.flush();
    await unlink(join(home, "project-profiles.json"));
    listing.unread = true;
    const store = create();
    expect(await refusal(store.profileOf(alphaId))).toBe(doubt);
    await store.flush();
    expect((await readdir(home)).includes("project-profiles.json")).toBe(false);
    listing.unread = false;
    expect(await refusal(create().profileOf(alphaId))).toBe(doubt);
  });

  it("removing a profile while some projects are doubted leaves them doubted", async () => {
    const { home, create } = await setUp();
    const first = create();
    const { profile } = await first.save(draft("Work"));
    await first.flush();
    await unlink(join(home, "project-profiles.json"));
    const store = create();
    await store.use(alphaId, profile.id);
    await store.remove(profile.id);
    expect(await store.profileOf(alphaId)).toBeUndefined();
    expect(await refusal(store.profileOf(betaId))).toBe(doubt);
  });

  it("never writes project-profiles.json on a save while it can't tell which projects to doubt", async () => {
    const { home, create, listing } = await setUp();
    const first = create();
    await first.save(draft("Work"));
    await first.flush();
    await unlink(join(home, "project-profiles.json"));
    listing.failures = 2;
    const store = create();
    await store.save(draft("Home"));
    await store.flush();
    expect((await readdir(home)).includes("project-profiles.json")).toBe(false);
    expect(await refusal(create().profileOf(alphaId))).toBe(doubt);
  });

  it("refuses a pick while it can't list the projects, and records it once it can", async () => {
    const { home, create, listing } = await setUp();
    const first = create();
    const { profile } = await first.save(draft("Work"));
    await first.flush();
    await unlink(join(home, "project-profiles.json"));
    listing.failures = 2;
    const store = create();
    expect(await refusal(store.use(alphaId, null))).toBe(projectsUnread);
    expect(await refusal(store.use(alphaId, profile.id))).toBe(projectsUnread);
    await store.use(alphaId, profile.id);
    expect(await store.list()).toMatchObject({
      used: [{ projectId: alphaId, profileId: profile.id }],
      unsure: [betaId],
    });
    expect(await store.profileOf(alphaId)).toEqual(profile);
  });

  it("a removal that fails part way refuses its projects and finishes on a retry", async () => {
    const { home, create } = await setUp();
    const store = create();
    const { profile } = await store.save(draft("Work"));
    await store.use(alphaId, profile.id);
    await store.flush();
    const block = async (name: string) => {
      await rename(join(home, name), join(home, `${name}.kept`));
      await mkdir(join(home, name, "inside"), { recursive: true });
    };
    const unblock = async (name: string) => {
      await rmdir(join(home, name, "inside"));
      await rmdir(join(home, name));
      await rename(join(home, `${name}.kept`), join(home, name));
    };
    await block("project-profiles.json");
    expect(await refusal(store.remove(profile.id))).toBe(notSaved);
    expect(await store.profileOf(alphaId)).toEqual(profile);
    await unblock("project-profiles.json");
    await block("profiles.json");
    expect(await refusal(store.remove(profile.id))).toBe(removingWork);
    expect((await store.list()).profiles).toEqual([profile]);
    expect(await refusal(store.profileOf(alphaId))).toBe(removingWork);
    expect((await store.list()).unsure).toEqual([alphaId]);
    await store.flush();
    await unblock("profiles.json");
    await store.remove(profile.id);
    expect(await store.profileOf(alphaId)).toBeUndefined();
    await store.flush();
    expect(await create().list()).toMatchObject({ profiles: [], used: [], unsure: [] });
  });

  it("a retried removal never ends a doubt another profile's failed removal left", async () => {
    const { home, create } = await setUp();
    const store = create();
    const first = (await store.save(draft("Work"))).profile;
    const second = (await store.save(draft("Client"))).profile;
    await store.use(alphaId, first.id);
    await store.flush();
    const file = join(home, "profiles.json");
    const block = async () => {
      await rename(file, `${file}.kept`);
      await mkdir(join(file, "inside"), { recursive: true });
    };
    const unblock = async () => {
      await rmdir(join(file, "inside"));
      await rmdir(file);
      await rename(`${file}.kept`, file);
    };
    await block();
    expect(await refusal(store.remove(first.id))).toBe(removingWork);
    await store.use(alphaId, second.id);
    expect(await refusal(store.remove(second.id))).toBe(removingClient);
    await unblock();
    await store.remove(first.id);
    expect(await refusal(store.profileOf(alphaId))).toBe(removingClient);
    await store.remove(second.id);
    expect(await store.profileOf(alphaId)).toBeUndefined();
  });

  it("keeps a doubted project refused until its pick is saved", async () => {
    const { home, create } = await setUp();
    const first = create();
    await first.save(draft("Work"));
    await first.flush();
    await unlink(join(home, "project-profiles.json"));
    const store = create();
    expect(await refusal(store.profileOf(alphaId))).toBe(doubt);
    const gate = Promise.withResolvers<undefined>();
    const entered = Promise.withResolvers<undefined>();
    held.gate = gate.promise;
    held.entered = () => {
      entered.resolve(undefined);
    };
    try {
      const picking = store.use(alphaId, null);
      await entered.promise;
      expect(await refusal(store.profileOf(alphaId))).toBe(doubt);
      gate.resolve(undefined);
      await picking;
    } finally {
      held.gate = undefined;
      held.entered = undefined;
    }
    expect(await store.profileOf(alphaId)).toBeUndefined();
  });

  it("a removal whose last write fails says so, and a retry or a restart finishes it", async () => {
    const unfinished =
      "Satellite removed the profile but couldn't move its projects to your setup yet. Try again.";
    for (const finish of ["retry", "restart"] as const) {
      const { create, cleaned } = await setUp();
      const store = create();
      const { profile } = await store.save(draft("Work"));
      await store.use(alphaId, profile.id);
      held.refuse = (value) => !("removing" in value);
      try {
        expect(await refusal(store.remove(profile.id))).toBe(unfinished);
      } finally {
        held.refuse = undefined;
      }
      expect((await store.list()).profiles).toEqual([]);
      expect(await refusal(store.profileOf(alphaId))).toBe(removalLeft);
      await store.flush();
      const done = finish === "retry" ? store : create();
      cleaned.forgot.length = 0;
      expect(await done.remove(profile.id)).toEqual(finish === "retry" ? [alphaId] : []);
      expect(cleaned.forgot).toEqual([[alphaId]]);
      expect(await done.remove(profile.id)).toEqual([]);
      expect(await done.profileOf(alphaId)).toBeUndefined();
      await done.flush();
      expect(await create().list()).toMatchObject({ profiles: [], used: [], unsure: [] });
      expect(await refusal(done.remove(unknownId))).toBe("That profile is not in Satellite.");
    }
  });

  it("keeps an unfinished removal and its refusals while profiles.json can't be read", async () => {
    const { home, create } = await setUp();
    const store = create();
    const { profile } = await store.save(draft("Work"));
    await store.use(alphaId, profile.id);
    await store.flush();
    const file = join(home, "profiles.json");
    const kept = await readFile(file, "utf8");
    await rename(file, `${file}.kept`);
    await mkdir(join(file, "inside"), { recursive: true });
    expect(await refusal(store.remove(profile.id))).toBe(removingWork);
    await rmdir(join(file, "inside"));
    await rmdir(file);
    await rename(`${file}.kept`, file);
    await writeFile(file, "{ not json");
    const unread = create();
    expect(await refusal(unread.remove(profile.id))).toBe(notSaved);
    expect(await refusal(unread.profileOf(alphaId))).toBe(unreadable);
    await unread.flush();
    await writeFile(file, kept);
    const back = create();
    expect(await back.profileOf(alphaId)).toBeUndefined();
    expect(await back.remove(profile.id)).toEqual([]);
    expect((await back.list()).profiles).toEqual([]);
  });

  it("forgetting a project drops it from an unfinished removal in the same write", async () => {
    const { home, create } = await setUp();
    const store = create();
    const { profile } = await store.save(draft("Work"));
    await store.use(alphaId, profile.id);
    await store.flush();
    const file = join(home, "profiles.json");
    await rename(file, `${file}.kept`);
    await mkdir(join(file, "inside"), { recursive: true });
    expect(await refusal(store.remove(profile.id))).toBe(removingWork);
    await store.forgetProject(alphaId);
    await store.flush();
    const saved: unknown = JSON.parse(await readFile(join(home, "project-profiles.json"), "utf8"));
    expect(saved).toEqual({
      version: 1,
      used: [],
      removing: [{ profileId: profile.id, projects: [] }],
    });
    await rmdir(join(file, "inside"));
    await rmdir(file);
    await rename(`${file}.kept`, file);
  });

  it("a restart before the profile write finishes the removal", async () => {
    const { home, create } = await setUp();
    const store = create();
    const { profile } = await store.save(draft("Work"));
    await store.use(alphaId, profile.id);
    await store.flush();
    await writeFile(
      join(home, "project-profiles.json"),
      JSON.stringify({
        version: 1,
        used: [],
        removing: [{ profileId: profile.id, projects: [alphaId] }],
      }),
    );
    const later = create();
    expect(await later.profileOf(alphaId)).toBeUndefined();
    expect((await later.list()).profiles).toEqual([]);
    await later.flush();
    expect((await create().list()).profiles).toEqual([]);
  });

  it("a pick that starts the recovery of its profile's removal refuses the gone profile", async () => {
    const { home, create } = await setUp();
    const store = create();
    const { profile } = await store.save(draft("Work"));
    await store.flush();
    await writeFile(
      join(home, "project-profiles.json"),
      JSON.stringify({
        version: 1,
        used: [],
        removing: [{ profileId: profile.id, projects: [] }],
      }),
    );
    const later = create();
    await expect(later.use(alphaId, profile.id)).rejects.toThrow();
    expect(await later.profileOf(alphaId)).toBeUndefined();
  });

  it("a restart between the profile write and the last one moves the projects to your setup", async () => {
    const { home, create, cleaned } = await setUp();
    const store = create();
    const { profile } = await store.save(draft("Work"));
    await store.use(alphaId, profile.id);
    await store.flush();
    await writeFile(
      join(home, "project-profiles.json"),
      JSON.stringify({
        version: 1,
        used: [],
        removing: [{ profileId: profile.id, projects: [alphaId] }],
      }),
    );
    await writeFile(join(home, "profiles.json"), JSON.stringify({ version: 1, profiles: [] }));
    cleaned.forgot.length = 0;
    const later = create();
    expect(await later.profileOf(alphaId)).toBeUndefined();
    expect(cleaned.forgot).toEqual([[alphaId]]);
    expect(await later.remove(profile.id)).toEqual([]);
  });

  it("a pick during an unfinished removal keeps the project out of what the removal moves", async () => {
    const { home, create, cleaned } = await setUp();
    const store = create();
    const work = (await store.save(draft("Work"))).profile;
    const client = (await store.save(draft("Client"))).profile;
    await store.use(alphaId, work.id);
    await store.use(betaId, work.id);
    await store.flush();
    const file = join(home, "profiles.json");
    await rename(file, `${file}.kept`);
    await mkdir(join(file, "inside"), { recursive: true });
    expect(await refusal(store.remove(work.id))).toBe(removingWork);
    await store.use(alphaId, client.id);
    await rmdir(join(file, "inside"));
    await rmdir(file);
    await rename(`${file}.kept`, file);
    const picked = cleaned.forgot.length;
    expect(await store.remove(work.id)).toEqual([betaId]);
    expect(cleaned.forgot.slice(picked).flat()).not.toContain(alphaId);
    expect(await store.profileOf(alphaId)).toEqual(client);
    expect(await store.profileOf(betaId)).toBeUndefined();
  });

  it("every mix of unreadable files gives one notice the page accepts", () => {
    const kinds = ["read", "missing", "set-aside", "not-moved", "not-read", "newer"] as const;
    const schema = bridgeRequests["profiles.list"].response.shape.notice;
    for (const first of kinds) {
      for (const second of kinds) {
        const notice = noticeFor([
          ["profiles.json", first],
          ["project-profiles.json", second],
        ]);
        expect(schema.safeParse(notice).success).toBe(true);
      }
    }
    expect(
      noticeFor([
        ["profiles.json", "set-aside"],
        ["project-profiles.json", "set-aside"],
      ]),
    ).toBe(
      "Satellite couldn't read profiles.json and project-profiles.json and set them aside, so it won't start a project's tools until you restart it. Then check each project's profile.",
    );
  });
});
