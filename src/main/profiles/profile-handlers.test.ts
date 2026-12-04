import { mkdir, mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { BridgeOwner } from "../bridge/registry.ts";
import type { StoredProject } from "../projects/projects-file.ts";
import { createLastSessions } from "../sessions/last-sessions.ts";
import { accountCleanup, createProfileHandlers } from "./profile-handlers.ts";
import { createProfileStore } from "./profile-store.ts";

const switched = "0b9d6c1e-2f3a-4b5c-8d7e-9f0a1b2c3d4e";
const untouched = "5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d";
const workspace = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const sessionId = "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a";
const owner: BridgeOwner = { id: 1, emit: () => undefined, onGone: () => undefined };
const same = { choice: "same", copy: false } as const;

describe("profiles.use", () => {
  it("forgets that project's saved sessions and pull request reads and touches no other project", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "satellite-use-")));
    const setup = join(home, "setup");
    await mkdir(setup);
    const projects: StoredProject[] = [
      {
        id: switched,
        path: join(home, "switched"),
        workspaces: [
          { id: workspace, name: "fix", path: join(home, "worktrees", "fix"), branch: "fix" },
        ],
      },
      { id: untouched, path: join(home, "untouched"), workspaces: [] },
    ];
    const store = {
      list: () => Promise.resolve(projects),
      writable: () => Promise.resolve(true),
      project: (id: string) => {
        const found = projects.find((project) => project.id === id);
        return found === undefined ? Promise.reject(new Error("gone")) : Promise.resolve(found);
      },
    };
    const last = createLastSessions(home);
    const stopReads = vi.fn<(covers: (folder: string) => boolean) => Promise<void>>(() =>
      Promise.resolve(),
    );
    const profiles = createProfileStore({
      home,
      store,
      accounts: accountCleanup({ last, store, stopReads }),
      chooseFolder: () => Promise.resolve(undefined),
      window: () => undefined,
      yourFolders: () =>
        Promise.resolve({
          claude: join(setup, "claude"),
          codex: join(setup, "codex"),
          gh: join(setup, "gh"),
          claudeJson: join(setup, ".claude.json"),
          claudeGiven: join(setup, "claude"),
        }),
    });
    const refs = [
      { projectId: switched, workspace: "main" },
      { projectId: switched, workspace },
      { projectId: untouched, workspace: "main" },
    ] as const;
    for (const ref of refs) await last.set(ref, sessionId);
    const handlers = createProfileHandlers(profiles);
    const { profile } = await handlers["profiles.save"](
      {
        id: null,
        name: "Work",
        hue: "sky",
        parts: { claude: same, codex: same, gh: same },
        commits: null,
      },
      owner,
    );

    await handlers["profiles.use"]({ projectId: switched, profileId: profile.id }, owner);
    await last.flush();

    expect(await profiles.profileOf(switched)).toMatchObject({ id: profile.id });
    const reloaded = createLastSessions(home);
    expect(await reloaded.get(refs[0])).toBeUndefined();
    expect(await reloaded.get(refs[1])).toBeUndefined();
    expect(await reloaded.get(refs[2])).toBe(sessionId);
    expect(stopReads).toHaveBeenCalledTimes(2);
    const [covers] = stopReads.mock.calls[0] ?? [() => false];
    expect(covers(join(home, "switched"))).toBe(true);
    expect(covers(join(home, "worktrees", "fix"))).toBe(true);
    expect(covers(join(home, "untouched"))).toBe(false);
  });

  it("removing a profile answers the projects it moved and forgets only theirs", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "satellite-remove-")));
    const setup = join(home, "setup");
    await mkdir(setup);
    const projects: StoredProject[] = [
      { id: switched, path: join(home, "switched"), workspaces: [] },
      { id: untouched, path: join(home, "untouched"), workspaces: [] },
    ];
    const store = {
      list: () => Promise.resolve(projects),
      writable: () => Promise.resolve(true),
      project: (id: string) => {
        const found = projects.find((project) => project.id === id);
        return found === undefined ? Promise.reject(new Error("gone")) : Promise.resolve(found);
      },
    };
    const last = createLastSessions(home);
    const stopReads = vi.fn<(covers: (folder: string) => boolean) => Promise<void>>(() =>
      Promise.resolve(),
    );
    const profiles = createProfileStore({
      home,
      store,
      accounts: accountCleanup({ last, store, stopReads }),
      chooseFolder: () => Promise.resolve(undefined),
      window: () => undefined,
      yourFolders: () =>
        Promise.resolve({
          claude: join(setup, "claude"),
          codex: join(setup, "codex"),
          gh: join(setup, "gh"),
          claudeJson: join(setup, ".claude.json"),
          claudeGiven: join(setup, "claude"),
        }),
    });
    for (const projectId of [switched, untouched]) {
      await last.set({ projectId, workspace: "main" }, sessionId);
    }
    const handlers = createProfileHandlers(profiles);
    const draft = {
      id: null,
      name: "Work",
      hue: "sky",
      parts: { claude: same, codex: same, gh: same },
      commits: null,
    } as const;
    const { profile } = await handlers["profiles.save"](draft, owner);
    await profiles.use(switched, profile.id);
    expect(await handlers["profiles.remove"]({ id: profile.id }, owner)).toEqual({
      projects: [switched],
    });
    expect(await last.get({ projectId: switched, workspace: "main" })).toBeUndefined();
    expect(await last.get({ projectId: untouched, workspace: "main" })).toBe(sessionId);
    expect(await profiles.profileOf(switched)).toBeUndefined();
  });

  it("fails with a sentence when the saved sessions can't be forgotten", async () => {
    const logged = vi.spyOn(console, "error").mockReturnValue(undefined);
    try {
      const accounts = accountCleanup({
        last: { forgetProject: () => Promise.reject(new Error("disk full")) },
        store: {
          project: () =>
            Promise.resolve({ id: switched, path: join(tmpdir(), "switched"), workspaces: [] }),
        },
        stopReads: () => Promise.resolve(),
      });
      await expect(accounts.forget([switched])).rejects.toThrow(
        "Satellite couldn't clear this project's saved conversations, so it didn't finish switching. Try again.",
      );
    } finally {
      logged.mockRestore();
    }
  });
});
