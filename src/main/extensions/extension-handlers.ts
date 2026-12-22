import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, realpath, rename, rm } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import type { BrowserWindow, MessageBoxOptions } from "electron";
import type { BridgeRequest, ExtensionView } from "../../shared/bridge-contract.ts";
import type { ViewContext } from "../../shared/extensions/view-messages.ts";
import {
  extensionLimits,
  isNewerVersion,
  manifestFileName,
  readManifest,
  runsOn,
  tagVersion,
  type ManifestRead,
} from "../../shared/extensions/manifest.ts";
import { officialFrom } from "../../shared/extensions/official.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import type { BridgeHandlers, BridgeOwner } from "../bridge/registry.ts";
import { isDeck } from "../../shared/deck.ts";
import { revealInFolder } from "../platform/browser.ts";
import { nonBlocking, noFollow, readUpTo } from "../platform/file-system.ts";
import {
  isFullyQualified,
  isInsidePath,
  realpathOrUndefined,
  resolveInside,
} from "../platform/paths.ts";
import { profileOverlay } from "../profiles/profile-environment.ts";
import type { ProfileStore } from "../profiles/profile-store.ts";
import type { ProjectStore } from "../projects/project-list.ts";
import { shownFolder } from "../projects/project-list.ts";
import type { Watch } from "../watch/watch-service.ts";
import {
  createExtensionList,
  discardOtherVersions,
  extensionsFolder,
  installedFolder,
  moved,
  sameSource,
  trashInstalled,
  withEntry,
  type ExtensionEntry,
} from "./extension-list.ts";
import {
  createStoreQueue,
  dataFolder,
  fingerprintOf,
  sharedFolder,
  storeFingerprint,
  storeList,
  storeName,
  storeRead,
  storeRemove,
  storeWrite,
} from "./extension-store.ts";
import { runTool } from "../platform/tools.ts";
import { fetchRelease, latestTag, type FetchedRelease, type RunGh } from "./github-install.ts";
import { readIcon } from "./extension-icon.ts";
import { declaredHelper, resolveHelper } from "./helper-command.ts";
import { createHelpers, type HelperLaunch } from "./helper-process.ts";
import { fitsHelperQuestion, helperQuestion } from "./helper-question.ts";

type Channel =
  | "extensions.list"
  | "extensions.add-folder"
  | "extensions.add-github"
  | "extensions.check-updates"
  | "extensions.update"
  | "extensions.project-data"
  | "extensions.set-on"
  | "extensions.move"
  | "extensions.remove"
  | "extensions.reload"
  | "extensions.reveal"
  | "extensions.watch"
  | "extensions.views-hidden"
  | "extensions.store-read"
  | "extensions.store-write"
  | "extensions.store-list"
  | "extensions.store-remove"
  | "extensions.helper-send"
  | "extensions.helper-restart";
export interface Extensions {
  handlers: Pick<BridgeHandlers, Channel>;
  isServed(id: string): boolean;
  folderOf(id: string): Promise<string | undefined>;
  hideViews(boundMs: number): Promise<void>;
  profilesChanged(): Promise<void>;
  flush(): Promise<void>;
  settleData(): Promise<void>;
  forgetProject(projectId: string): Promise<void>;
}
interface ExtensionsOptions {
  home: string;
  store: Pick<ProjectStore, "list">;
  watch: Pick<Watch, "watchFiles">;
  chooseFolder: (window: BrowserWindow | undefined) => Promise<string | undefined>;
  trash: (path: string) => Promise<void>;
  window: () => BrowserWindow | undefined;
  profiles: Pick<ProfileStore, "profileOf">;
  confirm: (question: MessageBoxOptions) => Promise<boolean>;
}
interface Installed {
  entry: ExtensionEntry;
  read: ManifestRead;
  icon: string | null;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const knownLimit = 50_000;
const checkEveryMs = 3_600_000;
const hideMs = 1000;

async function readManifestFile(folder: string, id?: string): Promise<ManifestRead> {
  const unreadable: ManifestRead = {
    ok: false,
    problem: `Satellite can't read its ${manifestFileName}.`,
  };
  const file = await resolveInside(folder, manifestFileName);
  const handle =
    file === undefined
      ? undefined
      : await open(file, constants.O_RDONLY | noFollow | nonBlocking).catch(() => undefined);
  if (handle === undefined) return unreadable;
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > extensionLimits.manifestBytes) return unreadable;
    const bytes = await readUpTo(handle, extensionLimits.manifestBytes);
    if (bytes.length > extensionLimits.manifestBytes) return unreadable;
    const read = readManifest(JSON.parse(bytes.toString("utf8")));
    if (read.ok && id !== undefined && read.manifest.id !== id) {
      return { ok: false, problem: `Its id changed from ${id}, so add it again.` };
    }
    return read;
  } catch {
    return unreadable;
  } finally {
    await handle.close();
  }
}

function serialized<T>(work: () => Promise<T>): () => Promise<T> {
  let queue: Promise<unknown> = Promise.resolve();
  return () => {
    const run = queue.then(work, work);
    queue = run.catch(() => undefined);
    return run;
  };
}

function approvalOf({ entry, read }: Installed): ExtensionEntry["approved"] {
  const command = read.ok ? declaredHelper(read.manifest) : undefined;
  if (command === undefined) return null;
  return { command, sha256: entry.source.kind === "github" ? entry.source.sha256 : null };
}

function isApproved(installed: Installed): boolean {
  const approval = approvalOf(installed);
  return approval === null || JSON.stringify(approval) === JSON.stringify(installed.entry.approved);
}

function shown(installed: Installed): ExtensionView {
  const { entry, read, icon } = installed;
  const manifest = read.ok ? read.manifest : undefined;
  return {
    id: entry.id,
    name: manifest?.name ?? entry.id,
    icon,
    version: manifest?.version ?? entry.version,
    description: manifest?.description ?? "",
    source:
      entry.source.kind === "folder"
        ? { kind: "folder", folder: shownFolder(entry.source.path) }
        : { kind: "github", repository: entry.source.repository, tag: entry.source.tag },
    on: entry.on && isApproved(installed),
    available: manifest === undefined || runsOn(manifest, process.platform),
    helper: manifest?.helper !== undefined,
    problem: read.ok ? null : read.problem,
    views: manifest?.views ?? [],
  };
}

function offProblem(read: ManifestRead): string | undefined {
  if (!read.ok) return read.problem;
  if (!runsOn(read.manifest, process.platform)) return "This extension isn't available here.";
  if (read.manifest.helper !== undefined && declaredHelper(read.manifest) === undefined) {
    return "This extension's helper doesn't run here.";
  }
  return undefined;
}

export function createExtensions({
  home,
  store,
  watch,
  chooseFolder,
  window,
  trash,
  profiles,
  confirm,
}: ExtensionsOptions): Extensions {
  const list = createExtensionList(home);
  const pages = new Set<BridgeOwner>();
  const hiding = new Map<string, { page: BridgeOwner; settle: () => void }>();
  const watching = new Map<BridgeOwner, ReadonlySet<string>>();
  const known = new Map<string, string>();
  let installed: Installed[] = [];
  let served = new Map<string, string>();
  let roots = new Map<string, string>();
  const leaving = new Set<string>();
  const rescanned = new Set<string>();
  const inOrder = createStoreQueue();
  let context: ViewContext = { project: null, workspace: null };
  const helpers = createHelpers({
    overlayOf: async (projectId) => profileOverlay(await profiles.profileOf(projectId)),
    emit: (event) => {
      for (const page of pages) page.emit("extensions.helper-message", event);
    },
  });
  const latest = new Map<string, { tag: string | null; at: number }>();
  const notNewer = new Map<string, string>();
  let installing = false;
  const stopping = new AbortController();
  const runGh: RunGh = (args, timeoutMs) =>
    runTool("gh", args, { timeoutMs, signal: stopping.signal });

  const refresh = serialized(async () => {
    const entries = await list.entries();
    installed = await Promise.all(
      entries.map(async (entry) => {
        const folder = installedFolder(home, entry);
        const read = await readManifestFile(folder, entry.id);
        const path = read.ok ? read.manifest.icon : undefined;
        const icon = path === undefined ? null : await readIcon(folder, path);
        return { entry, read, icon };
      }),
    );
    served = new Map(
      installed
        .filter((each) => each.entry.on && offProblem(each.read) === undefined && isApproved(each))
        .map(({ entry }) => [entry.id, installedFolder(home, entry)]),
    );
    return { extensions: installed.map(shown) };
  });
  const loaded = refresh().catch((error: unknown) => {
    console.error("Satellite could not read its extensions", error);
  });

  const changed = async (next: (entries: readonly ExtensionEntry[]) => ExtensionEntry[]) => {
    await list.change(next);
    return told();
  };

  const told = async () => {
    const answer = await refresh();
    for (const page of pages) page.emit("extensions.changed", answer);
    await rewatch();
    return answer;
  };

  const installedOf = (id: string) => {
    const found = installed.find(({ entry }) => entry.id === id);
    if (found === undefined) {
      throw new BridgeFailure("not-found", "That extension isn't installed anymore.");
    }
    return found;
  };

  const know = (key: string, print: string) => {
    if (known.size >= knownLimit) known.clear();
    known.set(key, print);
  };

  const storedPaths = async (root: string, id: string, onDisk: boolean) => {
    const paths = [...known.keys()]
      .filter((key) => key.startsWith(`${id}/`))
      .map((key) => join(root, ...key.split("/").slice(1)));
    for (const below of onDisk ? await readdir(root).catch(() => []) : []) {
      const names = await readdir(join(root, below)).catch(() => []);
      paths.push(...names.map((name) => join(root, below, name)));
    }
    return [...new Set(paths)];
  };

  const onFiles = async (root: string, changed: string[] | undefined) => {
    const id = roots.get(root);
    if (id === undefined) return;
    const whole =
      changed === undefined || changed.some((path) => relative(root, path).split(sep).length < 2);
    const stored = whole ? await storedPaths(root, id, rescanned.has(root)) : [];
    const paths = [...new Set([...(changed ?? []), ...stored])];
    if (whole) rescanned.add(root);
    for (const path of paths) {
      const parts = relative(root, path).split(sep);
      const [below = "", name = ""] = parts;
      if (parts.length !== 2 || !storeName.test(name)) continue;
      if (below !== sharedFolder && !uuid.test(below)) continue;
      const project = below === sharedFolder ? null : below;
      const key = `${id}/${below}/${name}`;
      void inOrder(id, async () => {
        const print = await storeFingerprint({ home, id, project }, name);
        if (known.get(key) === print) return;
        know(key, print);
        tell({ id, project, name });
      });
    }
  };

  const tell = (
    change: { id: string; project: string | null; name: string },
    from?: BridgeOwner,
  ) => {
    for (const [page, ids] of watching) {
      if (page !== from && ids.has(change.id)) page.emit("extensions.store-changed", change);
    }
  };

  const rewatch = serialized(async () => {
    const ids = new Set([...watching.values()].flatMap((each) => [...each]));
    const next = new Map<string, string>();
    for (const id of [...ids].filter((each) => served.has(each) && !leaving.has(each))) {
      const folder = dataFolder(home, id);
      await mkdir(folder, { recursive: true, mode: 0o700 }).catch(() => undefined);
      next.set(await realpath(folder).catch(() => folder), id);
    }
    roots = next;
    for (const root of [...rescanned]) if (!roots.has(root)) rescanned.delete(root);
    watch.watchFiles([...roots.keys()], (root, paths) => {
      void onFiles(root, paths);
    });
    const launches = new Map<string, HelperLaunch>();
    for (const { entry, read } of installed) {
      const folder = served.get(entry.id);
      const command = read.ok ? declaredHelper(read.manifest) : undefined;
      if (!ids.has(entry.id) || leaving.has(entry.id) || folder === undefined) continue;
      if (command !== undefined) {
        launches.set(entry.id, { folder, command, data: dataFolder(home, entry.id) });
      }
    }
    await helpers.run(launches, context).catch((error: unknown) => {
      console.error("Satellite could not start or stop extension helpers", error);
    });
  });

  const place = async ({ id, project }: { id: string; project: string | null }) => {
    await loaded;
    const viewed = installed.some(
      ({ entry, read }) => entry.id === id && read.ok && read.manifest.views.length > 0,
    );
    if (!served.has(id) || !viewed || leaving.has(id)) {
      throw new BridgeFailure("refused", "That extension is off.");
    }
    if (
      project !== null &&
      !isDeck(project) &&
      !(await store.list()).some((each) => each.id === project)
    ) {
      throw new BridgeFailure("not-found", "That project isn't in Satellite anymore.");
    }
    return { home, id, project };
  };

  const remember = (
    { id, project }: { id: string; project: string | null },
    name: string,
    text: string | null,
  ) => {
    know(`${id}/${project ?? sharedFolder}/${name}`, fingerprintOf(text));
  };

  const addFolder = async (): Promise<ExtensionEntry | undefined> => {
    const chosen = await chooseFolder(window());
    if (chosen === undefined) return undefined;
    const path = isFullyQualified(chosen) ? await realpathOrUndefined(chosen) : undefined;
    const realHome = (await realpathOrUndefined(home)) ?? home;
    if (path === undefined) {
      throw new BridgeFailure("refused", "Choose a folder on this computer.");
    }
    if (isInsidePath(path, realHome) || isInsidePath(realHome, path)) {
      throw new BridgeFailure("refused", "Choose a folder outside Satellite's own home.");
    }
    const read = await readManifestFile(path);
    if (!read.ok) throw new BridgeFailure("refused", read.problem);
    if (read.manifest.id.startsWith("satellite.")) {
      throw new BridgeFailure("refused", "Ids starting with satellite. come only from Satellite.");
    }
    return {
      id: read.manifest.id,
      source: { kind: "folder", path },
      version: read.manifest.version,
      on: offProblem(read) === undefined && read.manifest.helper === undefined,
      approved: null,
    };
  };

  const approve = async (found: Installed): Promise<boolean> => {
    const approval = approvalOf(found);
    if (approval === null || isApproved(found) || !found.read.ok) return true;
    const { entry, read } = found;
    const folder = installedFolder(home, entry);
    const resolved = await resolveHelper(folder, approval.command);
    if (!resolved.ok) throw new BridgeFailure("refused", resolved.problem);
    if (!fitsHelperQuestion(approval.command)) {
      throw new BridgeFailure(
        "refused",
        "This helper's command is too long to show, so it stays off.",
      );
    }
    const source =
      entry.source.kind === "folder"
        ? shownFolder(entry.source.path)
        : `${entry.source.repository} at ${entry.source.tag}`;
    return confirm(
      helperQuestion({
        name: read.manifest.name,
        version: read.manifest.version,
        source,
        views: read.manifest.views.map(({ title }) => title),
        command: approval.command,
        folder: shownFolder(folder),
      }),
    );
  };

  const setOn = async ({ id, on }: BridgeRequest<"extensions.set-on">) => {
    await loaded;
    const found = installedOf(id);
    const problem = on ? offProblem(found.read) : undefined;
    if (problem !== undefined) throw new BridgeFailure("refused", problem);
    if (on && !(await approve(found))) return refresh();
    const approved = on ? approvalOf(found) : found.entry.approved;
    if (!on) await hideBeforeOff(id);
    return inOrder(id, () =>
      changed((entries) =>
        entries.map((each) => (each.id === id ? { ...each, on, approved } : each)),
      ),
    );
  };

  const placeRelease = async (
    repository: string,
    { tag, sha256, folder }: FetchedRelease,
    expected: string | undefined,
    olderToo: boolean,
  ) => {
    const read = await readManifestFile(folder);
    if (!read.ok) throw new BridgeFailure("refused", read.problem);
    const { id, version } = read.manifest;
    if (expected !== undefined && id !== expected) {
      throw new BridgeFailure("refused", `That release is ${id}, not ${expected}.`);
    }
    if (id.startsWith("satellite.") && officialFrom(id, repository) === undefined) {
      throw new BridgeFailure("refused", "Ids starting with satellite. come only from Satellite.");
    }
    const source = { kind: "github" as const, repository, tag, sha256 };
    const fits = async () => {
      const held = (await list.entries()).find((each) => each.id === id);
      if (held !== undefined && !sameSource(held.source, source)) {
        throw new BridgeFailure("refused", `Another extension already uses the id ${id}.`);
      }
      if (held?.version.toLowerCase() === version.toLowerCase()) {
        throw new BridgeFailure(
          "refused",
          `${read.manifest.name} ${version} is installed already.`,
        );
      }
      if (held !== undefined && !olderToo && !isNewerVersion(version, held.version)) {
        throw new BridgeFailure(
          "refused",
          `${read.manifest.name} ${version} isn't newer than the ${held.version} you have, and it may not read what the newer one saved. To go back anyway, add ${repository} from GitHub with the tag ${tag}.`,
        );
      }
      return held;
    };
    await fits().catch((error: unknown) => {
      if (expected !== undefined) notNewer.set(id, tag);
      throw error;
    });
    await hideBeforeOff(id);
    return inOrder(id, async () => {
      const held = await fits();
      const target = join(extensionsFolder(home), id, version);
      await mkdir(join(extensionsFolder(home), id), { recursive: true, mode: 0o700 });
      await rm(target, { recursive: true, force: true }).catch((error: unknown) => {
        console.error("Satellite could not clear an extension's folder", error);
        throw new BridgeFailure(
          "failed",
          `Satellite couldn't clear the files an earlier ${read.manifest.name} ${version} left, so it installed nothing. Try again in a moment.`,
        );
      });
      await rename(folder, target);
      const ready = (held?.on ?? true) && offProblem(read) === undefined;
      const helper = declaredHelper(read.manifest) !== undefined;
      const on = ready && !helper;
      const answer = await changed((entries) =>
        withEntry(entries, { id, source, version, on, approved: null }),
      ).catch(async (error: unknown) => {
        await rm(target, { recursive: true, force: true });
        throw error;
      });
      notNewer.delete(id);
      if (held !== undefined) await discardOtherVersions(home, id, version);
      return { ...answer, asks: ready && helper ? id : null };
    });
  };

  const install = async (repository: string, tag: string | null, expected?: string) => {
    if (installing) throw new BridgeFailure("refused", "Satellite is still installing one.");
    installing = true;
    try {
      await loaded;
      const fetched = await fetchRelease(home, repository, tag, runGh);
      try {
        return await placeRelease(
          repository,
          fetched,
          expected,
          expected === undefined && tag !== null,
        );
      } finally {
        await fetched.done();
      }
    } finally {
      installing = false;
    }
  };

  const newest = async (repository: string, fresh: boolean) => {
    const key = repository.toLowerCase();
    const known = latest.get(key);
    if (!fresh && known !== undefined && Date.now() - known.at < checkEveryMs) return known.tag;
    const tag = await latestTag(repository, runGh);
    latest.set(key, { tag, at: Date.now() });
    return tag;
  };

  const hideViews = async (boundMs: number, id: string | null = null) => {
    await Promise.all(
      [...pages].map(async (page) => {
        const ask = randomUUID();
        await new Promise<void>((settle) => {
          const timer = setTimeout(settle, boundMs);
          hiding.set(ask, {
            page,
            settle: () => {
              clearTimeout(timer);
              settle();
            },
          });
          page.emit("extensions.hide-views", { ask, id });
        });
        hiding.delete(ask);
      }),
    );
  };

  const hideBeforeOff = async (id: string) => {
    if (served.has(id)) await hideViews(hideMs, id);
  };

  return {
    handlers: {
      "extensions.list": async (_request, owner) => {
        await loaded;
        if (!pages.has(owner)) {
          pages.add(owner);
          owner.onGone(() => pages.delete(owner));
        }
        return { ...(await refresh()), notice: await list.notice() };
      },
      "extensions.add-folder": async () => {
        await loaded;
        const entry = await addFolder();
        if (entry === undefined) return { ...(await refresh()), added: false, asks: null };
        const { id } = entry;
        await hideBeforeOff(id);
        const answer = await inOrder(id, () => changed((entries) => withEntry(entries, entry)));
        const { read } = installedOf(id);
        const asks = offProblem(read) === undefined && !entry.on ? id : null;
        return { ...answer, added: true, asks };
      },
      "extensions.add-github": ({ repository, tag }) => install(repository, tag),
      "extensions.check-updates": async ({ id }) => {
        await loaded;
        const updates = [];
        for (const { entry } of installed) {
          const { source } = entry;
          if (source.kind !== "github" || (id !== null && entry.id !== id)) continue;
          const tag = await newest(source.repository, id !== null).catch((error: unknown) => {
            if (id !== null) throw error;
            latest.set(source.repository.toLowerCase(), { tag: null, at: Date.now() });
            return null;
          });
          if (tag === null) continue;
          const now = installed.find((each) => each.entry.id === entry.id)?.entry;
          if (now?.source.kind !== "github" || tag === now.source.tag) continue;
          const version = tagVersion(tag);
          if (version !== undefined && !isNewerVersion(version, now.version)) continue;
          if (notNewer.get(entry.id) !== tag) updates.push({ id: entry.id, tag });
        }
        return { updates };
      },
      "extensions.update": async ({ id }) => {
        await loaded;
        const { source } = installedOf(id).entry;
        if (source.kind !== "github") {
          throw new BridgeFailure("refused", "Only an extension from GitHub updates.");
        }
        const tag =
          (await newest(source.repository, false)) ?? (await newest(source.repository, true));
        return install(source.repository, tag, id);
      },
      "extensions.project-data": async ({ projectId }) => {
        await loaded;
        const held = await Promise.all(
          installed.map(({ entry }) =>
            lstat(join(dataFolder(home, entry.id), projectId)).then(
              () => true,
              () => false,
            ),
          ),
        );
        return { held: held.includes(true) };
      },
      "extensions.set-on": setOn,
      "extensions.move": async ({ id, by }) => {
        await loaded;
        installedOf(id);
        return changed((entries) => moved(entries, id, by));
      },
      "extensions.remove": async ({ id }) => {
        await loaded;
        installedOf(id);
        await hideBeforeOff(id);
        try {
          return await inOrder(id, async () => {
            leaving.add(id);
            await rewatch();
            await trashInstalled(home, id, trash);
            return changed((entries) => entries.filter((each) => each.id !== id));
          });
        } finally {
          leaving.delete(id);
          void rewatch();
        }
      },
      "extensions.reload": async ({ id }) => {
        await loaded;
        installedOf(id);
        return told();
      },
      "extensions.reveal": async ({ id }) => {
        await loaded;
        await revealInFolder(installedFolder(home, installedOf(id).entry));
        return {};
      },
      "extensions.watch": async ({ ids, context: shownContext }, owner) => {
        await loaded;
        context = shownContext;
        const first = !watching.has(owner);
        watching.set(owner, new Set(ids));
        if (first) {
          owner.onGone(() => {
            watching.delete(owner);
            void rewatch();
          });
        }
        await rewatch();
        return {};
      },
      "extensions.store-read": (request) =>
        inOrder(request.id, async () => {
          const text = await storeRead(await place(request), request.name);
          remember(request, request.name, text);
          return { text };
        }),
      "extensions.store-write": (request, owner) =>
        inOrder(request.id, async () => {
          await storeWrite(await place(request), request.name, request.text);
          remember(request, request.name, request.text);
          tell({ id: request.id, project: request.project, name: request.name }, owner);
          return {};
        }),
      "extensions.views-hidden": ({ ask }, owner) => {
        const asked = hiding.get(ask);
        if (asked?.page === owner) asked.settle();
        return Promise.resolve({});
      },
      "extensions.store-list": (request) =>
        inOrder(request.id, async () => ({ names: await storeList(await place(request)) })),
      "extensions.store-remove": (request, owner) =>
        inOrder(request.id, async () => {
          await storeRemove(await place(request), request.name);
          remember(request, request.name, null);
          tell({ id: request.id, project: request.project, name: request.name }, owner);
          return {};
        }),
      "extensions.helper-send": ({ id, text }) => {
        helpers.send(id, text);
        return Promise.resolve({});
      },
      "extensions.helper-restart": async ({ id }) => {
        await loaded;
        await helpers.restart(id);
        return {};
      },
    },
    isServed: (id) => served.has(id),
    folderOf: async (id) => {
      await loaded;
      return served.get(id);
    },
    hideViews,
    profilesChanged: () => rewatch(),
    flush: async () => {
      stopping.abort();
      await Promise.all([list.flush(), inOrder.idle(), helpers.stopAll()]);
    },
    settleData: async () => {
      await hideViews(hideMs);
      await inOrder.idle();
    },
    forgetProject: async (projectId) => {
      await loaded;
      await Promise.all(
        installed.map(({ entry }) =>
          inOrder(entry.id, async () => {
            const folder = join(dataFolder(home, entry.id), projectId);
            if (
              await lstat(folder).then(
                () => true,
                () => false,
              )
            )
              await trash(folder);
          }),
        ),
      );
    },
  };
}
