import { mkdir, mkdtemp, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { deckId, deckRef } from "../../shared/deck.ts";
import type { ProjectStore } from "../projects/project-list.ts";
import type { StoredProject } from "../projects/projects-file.ts";
import { noticeSubject } from "../inbox/notice-subject.ts";
import { noticeText } from "../inbox/notice-text.ts";
import type { ProfileStore } from "../profiles/profile-store.ts";
import { sessionFolder } from "../sessions/session-folder.ts";
import { deckFolder, onYourSetup, prepareDeck, withDeck } from "./deck.ts";

const projectId = "0b9d6c1e-2f3a-4b5c-8d7e-9f0a1b2c3d4e";
const refusal = { code: "failed", message: "Satellite couldn't make the Deck's folder." };
const linked = {
  code: "not-found",
  message: "The Deck's folder isn't a plain folder, so Satellite won't use it.",
};

async function temporaryHome(): Promise<string> {
  return realpath(await mkdtemp(join(tmpdir(), "satellite-deck-")));
}

function storeOf(project: StoredProject): ProjectStore {
  return {
    list: () => Promise.resolve([project]),
    project: (id) =>
      id === project.id ? Promise.resolve(project) : Promise.reject(new Error("not stored")),
    available: () => Promise.resolve(true),
    addWorkspace: () => Promise.resolve(),
    writable: () => Promise.resolve(true),
    removeWorkspace: () => Promise.resolve(),
    busy: new Set(),
    creating: new Set(),
    removing: new Set(),
  };
}

describe("prepareDeck", () => {
  it.skipIf(process.platform === "win32")("makes the folder for the user alone", async () => {
    const home = await temporaryHome();
    expect(await prepareDeck(home)).toBe(deckFolder(home));
    expect((await stat(deckFolder(home))).mode & 0o777).toBe(0o700);
  });

  it("makes the folder again after it was removed", async () => {
    const home = await temporaryHome();
    await prepareDeck(home);
    await writeFile(join(deckFolder(home), "notes.md"), "kept");
    expect(await prepareDeck(home)).toBe(deckFolder(home));
    await rm(deckFolder(home), { recursive: true });
    expect(await prepareDeck(home)).toBe(deckFolder(home));
    expect((await stat(deckFolder(home))).isDirectory()).toBe(true);
  });

  it("refuses a file in the Deck's place", async () => {
    const home = await temporaryHome();
    await writeFile(deckFolder(home), "");
    await expect(prepareDeck(home)).rejects.toMatchObject(refusal);
  });

  it.skipIf(process.platform === "win32")("refuses a link in the Deck's place", async () => {
    const home = await temporaryHome();
    const elsewhere = join(home, "elsewhere");
    await mkdir(elsewhere);
    await symlink(elsewhere, deckFolder(home));
    await expect(prepareDeck(home)).rejects.toMatchObject(refusal);
  });
});

describe("withDeck", () => {
  const stored: StoredProject = { id: projectId, path: "/code/alpha", workspaces: [] };

  it("answers the Deck for its id and leaves the list alone", async () => {
    const home = await temporaryHome();
    const store = withDeck(storeOf(stored), home);
    expect(await store.project(deckId)).toEqual({
      id: deckId,
      path: deckFolder(home),
      workspaces: [],
    });
    expect(await store.list()).toEqual([stored]);
  });

  it("passes every other id to the store", async () => {
    const store = withDeck(storeOf(stored), await temporaryHome());
    expect(await store.project(projectId)).toBe(stored);
    await expect(store.project("1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f")).rejects.toThrow(
      "not stored",
    );
  });

  it.skipIf(process.platform === "win32")(
    "refuses a link put in the Deck's place after it was made",
    async () => {
      const home = await temporaryHome();
      await prepareDeck(home);
      await rm(deckFolder(home), { recursive: true });
      await mkdir(join(home, "elsewhere"));
      await symlink(join(home, "elsewhere"), deckFolder(home));
      const store = withDeck(storeOf(stored), home);
      await expect(store.project(deckId)).rejects.toMatchObject(linked);
      await expect(sessionFolder(home, store, deckRef)).rejects.toMatchObject(linked);
    },
  );

  it("gives sessions the Deck's folder, and the gone sentence once it is removed", async () => {
    const home = await temporaryHome();
    const store = withDeck(storeOf(stored), home);
    await prepareDeck(home);
    expect(await sessionFolder(home, store, deckRef)).toBe(deckFolder(home));
    await rm(deckFolder(home), { recursive: true });
    await expect(sessionFolder(home, store, deckRef)).rejects.toMatchObject({
      code: "not-found",
      message: "That folder is gone, so nothing can start there.",
    });
  });
});

describe("the Deck elsewhere", () => {
  it("names a notice Deck, with no project after it", async () => {
    const store = storeOf({ id: projectId, path: "/code/alpha", workspaces: [] });
    expect(await noticeSubject(store, deckRef)).toEqual({
      project: "Deck",
      parent: null,
      workspace: null,
      deck: true,
    });
    expect(noticeText([{ project: "Deck", parent: null, workspace: null, deck: true }], 1)).toEqual(
      { title: "Deck needs you", body: "Claude Code is waiting for you in the Deck." },
    );
  });

  it("runs on your setup even when the profiles can't be read", async () => {
    const unreadable = new Error("Satellite can't read your profiles.");
    const profiles: Pick<ProfileStore, "profile" | "profileOf"> = {
      profile: () => Promise.reject(unreadable),
      profileOf: () => Promise.reject(unreadable),
    };
    const shown = onYourSetup(profiles);
    expect(await shown.profileOf(deckId)).toBeUndefined();
    await expect(shown.profileOf(projectId)).rejects.toBe(unreadable);
  });
});
