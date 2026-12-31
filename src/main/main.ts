import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { app, dialog, session } from "electron";
import type { InterfaceState } from "../shared/bridge-contract.ts";
import { createSavedAgents, type SavedAgents } from "./agents/saved-agents.ts";
import { registerBridge } from "./bridge/bridge-ipc.ts";
import { createChanges, type Changes } from "./changes/changes-handlers.ts";
import { protectHome } from "./changes/file-sides.ts";
import { createFiles, type Files } from "./files/files-handlers.ts";
import { createExtensions, type Extensions } from "./extensions/extension-handlers.ts";
import { noticeSubject } from "./inbox/notice-subject.ts";
import { createNotices, type Needing, type Notices } from "./inbox/notices.ts";
import { cutWithElectron } from "./looks/icon-image.ts";
import { createLooks, type Looks } from "./looks/project-looks.ts";
import { startedWithoutSandbox } from "./platform/browser-sandbox.ts";
import {
  chooseCloneFolder,
  chooseFolder,
  chooseImage,
  chooseProfileFolder,
} from "./platform/folder-dialog.ts";
import { createTurns } from "./profiles/account-asks.ts";
import { emptyOverlay, overlayLines, profileOverlay } from "./profiles/profile-environment.ts";
import { createProfileHandlers, sessionForgetter } from "./profiles/profile-handlers.ts";
import { createStatusReader } from "./profiles/profile-status.ts";
import { createProfileStore, type ProfileStore } from "./profiles/profile-store.ts";
import { createLimitsReader } from "./profiles/usage-limits.ts";
import { yourFolders } from "./profiles/your-folders.ts";
import { isInsidePath, samePath } from "./platform/paths.ts";
import { prepareSatelliteHome, satelliteHome } from "./platform/satellite-home.ts";
import {
  prepareSystemNotices,
  recordedLines,
  setAppBadge,
  showNotice,
  windowCountsInFront,
  windowTookFocus,
} from "./platform/system-notices.ts";
import { moveToTrash } from "./platform/trash.ts";
import { forkTerminals } from "./platform/terminal-child.ts";
import { createTerminals, type Terminals } from "./platform/terminal-client.ts";
import { boundedCount } from "./processes/bounded-count.ts";
import { createProcesses, type Processes } from "./processes/processes-handlers.ts";
import { withCopyReads } from "./cloud/copy-reads.ts";
import { packKit, type Kit } from "../cloud/kit-upload.ts";
import { readGithubRepository } from "./projects/github-remote.ts";
import { createProjectClone, type ProjectClone } from "./projects/project-clone.ts";
import { createProjects, shownFolder, type Projects } from "./projects/project-list.ts";
import { createPullRequests, type PullRequests } from "./pull-request/pull-request-reads.ts";
import { startHookListener, type HookListener } from "./sessions/hook-listener.ts";
import { createLastSessions, type LastSessions } from "./sessions/last-sessions.ts";
import { sessionFolder, sessionPlace } from "./sessions/session-folder.ts";
import {
  createInterfaceFile,
  interfaceHandlers,
  recordedWorkspaces,
  type InterfaceFile,
} from "./state/interface-file.ts";
import { closeFactsHandlers } from "./terminal/close-facts.ts";
import { linkHandlers } from "./terminal/link-handlers.ts";
import {
  createTerminalSessions,
  quitBoundMs,
  type TerminalSessions,
} from "./terminal/terminal-sessions.ts";
import { runTool } from "./platform/tools.ts";
import { checkCodexAlone, checkGrokAlone, checkTools, checkVercel } from "./tools/tool-check.ts";
import {
  appOrigin,
  handleAppProtocol,
  handleExtensionProtocol,
  registerAppScheme,
  rendererEntryUrl,
} from "./window/app-protocol.ts";
import { installAppMenu } from "./window/app-menu.ts";
import { hardenSession, hardenWebContents } from "./window/hardening.ts";
import {
  askToQuit,
  askToConfirm,
  bringToFront,
  createMainWindow,
  mainWindow,
  showTheme,
  zoomWindow,
  windowInFront,
} from "./window/main-window.ts";
import { windowFrameHandlers } from "./window/window-frame.ts";
import { createWatch, type Watch } from "./watch/watch-service.ts";
import { deckFolder, deckHandlers, deckProject, onYourSetup, withDeck } from "./deck/deck.ts";
import type { StoredProject } from "./projects/projects-file.ts";
import type { BridgeHandlers } from "./bridge/registry.ts";
import { forkWatcher } from "./watch/watcher-child.ts";
import { createPortBlocks } from "./workspaces/port-blocks.ts";
import { workspaceOverlay } from "./workspaces/workspace-environment.ts";
import { workspaceHandlers, type Workspaces } from "./workspaces/workspace-handlers.ts";
import { createQuitGate } from "./window/quit-gate.ts";
import type { Leaving, QuitFacts } from "./window/quit-question.ts";
import { createAppUpdater } from "./platform/app-updater.ts";
import { createCloudAccount } from "./cloud/cloud-account.ts";
import { createCloudSettings } from "./cloud/cloud-settings.ts";
import { createVercel } from "./cloud/vercel-command.ts";
import { isGuardedByVercel } from "./platform/stranger.ts";
import { openInBrowser } from "./platform/browser.ts";
import { createUpdates, type Updates } from "./updates/updates.ts";
import { settleForQuit } from "./window/quit-settle.ts";
import { prepareVerification, startedByDriver, underVerification } from "./window/verification.ts";

function allowedOrigin(entryUrl: string): string {
  return entryUrl.startsWith(`${appOrigin}/`) ? appOrigin : new URL(entryUrl).origin;
}

interface Parts {
  agents: SavedAgents;
  changes: Changes;
  cloud: ReturnType<typeof createCloudAccount>;
  clone: ProjectClone;
  deck: Pick<BridgeHandlers, "deck.prepare" | "deck.reveal">;
  extensions: Extensions;
  files: Files;
  home: string;
  interfaceFile: InterfaceFile;
  last: LastSessions;
  listening: Promise<HookListener | undefined>;
  looks: Looks;
  notices: Notices;
  processes: Processes;
  profiles: ProfileStore;
  projects: Projects;
  pullRequests: PullRequests;
  recorder: { flush(): Promise<void> };
  terminalProcess: Terminals;
  terminals: TerminalSessions;
  watch: Watch;
  workspaces: Workspaces;
}

const ptyKillAgent = "conpty_console_list_agent";

let leaving = false;
let leavingAs: Leaving = "quit";
let updates: Updates | undefined;

const realClock = {
  now: () => performance.now(),
  after: (ms: number, run: () => void) => {
    const timer = setTimeout(run, ms).unref();
    return {
      cancel: () => {
        clearTimeout(timer);
      },
    };
  },
};

let asking = false;

function restartToUpdate(): void {
  if (asking) return;
  leavingAs = "restart";
  app.quit();
}

async function quitFacts({ terminals, processes }: Parts): Promise<QuitFacts> {
  const states = terminals.quitStates();
  if (states.sessions === 0) return { ...states, processes: 0 };
  const counted = await boundedCount(() => processes.count());
  return { ...terminals.quitStates(), processes: counted };
}

async function start({
  agents,
  changes,
  cloud,
  clone,
  deck,
  extensions,
  files,
  home,
  interfaceFile,
  listening,
  looks,
  notices,
  processes,
  profiles,
  projects,
  pullRequests,
  terminals,
  watch,
  workspaces,
}: Parts): Promise<void> {
  await app.whenReady();
  prepareSystemNotices();
  await listening;
  const shownUpdates = createUpdates({
    updater: createAppUpdater,
    restart: restartToUpdate,
    quit: () => {
      app.quit();
    },
    clock: realClock,
  });
  updates = shownUpdates;
  const applyInterface = (state: InterfaceState) => {
    showTheme(state.theme);
    notices.setEnabled(state.notifications);
    shownUpdates.setEnabled(state.updates);
  };
  applyInterface((await interfaceFile.load()).state);
  const entryUrl = rendererEntryUrl();
  installAppMenu();
  await hardenSession(session.defaultSession, entryUrl, (id) => extensions.isServed(id));
  hardenWebContents(entryUrl, (id) => extensions.isServed(id));
  handleAppProtocol(join(app.getAppPath(), "out/renderer"));
  handleExtensionProtocol({
    folderOf: (id) => extensions.folderOf(id),
    runtimeRoot: join(app.getAppPath(), "out/extension-view"),
    developmentOrigin: entryUrl.startsWith(`${appOrigin}/`) ? undefined : allowedOrigin(entryUrl),
  });
  const profileHandlers = createProfileHandlers(profiles, () => {
    void extensions.profilesChanged();
  });
  const accountAsks = { home, version: app.getVersion(), inTurn: createTurns() };
  const statusReader = createStatusReader(accountAsks);
  const limitsReader = createLimitsReader(accountAsks);
  registerBridge(
    {
      "tools.check": checkTools,
      "tools.check-codex": checkCodexAlone,
      "tools.check-grok": checkGrokAlone,
      ...interfaceHandlers(interfaceFile, applyInterface, () => recordedWorkspaces(projects)),
      ...agents.handlers,
      ...profileHandlers,
      "profiles.status": async ({ id, fresh }) => {
        const overlay = id === null ? emptyOverlay : profileOverlay(await profiles.profile(id));
        if (fresh) await limitsReader.forget(overlay);
        return statusReader.read(id, overlay, fresh);
      },
      "profiles.limits": async ({ id, tool, fresh }) => {
        const overlay = id === null ? emptyOverlay : profileOverlay(await profiles.profile(id));
        return { limits: await limitsReader.read(tool, overlay, fresh) };
      },
      "profiles.environment": async ({ id }) =>
        overlayLines(profileOverlay(await profiles.profile(id)), shownFolder),
      ...projects.handlers,
      ...looks.handlers,
      ...workspaces.handlers,
      ...terminals.handlers,
      ...closeFactsHandlers({
        closeState: (id, owner) => terminals.closeState(id, owner),
        countOf: (id) => processes.countOf(id),
      }),
      ...changes.handlers,
      ...cloud.handlers,
      ...clone.handlers,
      ...files.handlers,
      ...pullRequests.handlers,
      ...withCopyReads(cloud.reads, {
        ...changes.handlers,
        ...files.handlers,
        ...pullRequests.handlers,
      }),
      ...processes.handlers,
      ...linkHandlers(),
      "inbox.dismiss": (request, owner) =>
        Promise.resolve().then(() => {
          if ("session" in request) {
            if (!cloud.inbox.dismiss(request.session)) terminals.dismiss(request.session, owner);
          } else pullRequests.dismiss(request.pullRequest, owner);
          return {};
        }),
      ...windowFrameHandlers,
      "window.zoom": ({ step }) => {
        zoomWindow(step);
        return Promise.resolve({});
      },
      ...shownUpdates.handlers,
      ...watch.handlers,
      ...deck,
      ...extensions.handlers,
    },
    allowedOrigin(entryUrl),
  );
  const window = await createMainWindow(entryUrl, () => leaving);
  window.on("focus", () => {
    windowTookFocus(() => {
      notices.seen();
    });
  });
}

function failStart(error: unknown): void {
  const reason = error instanceof Error ? error.message : String(error);
  console.error(`Satellite could not start and is quitting. ${reason}`);
  app.exit(1);
}

async function refuseWithoutSandbox(): Promise<void> {
  if (!underVerification()) {
    await app.whenReady();
    dialog.showErrorBox(
      "Satellite needs its sandbox to start",
      "Satellite was started without the sandbox that keeps what it shows away from your files, so it is quitting. Your projects and workspaces stay as they are.\n\nIf your menu entry or command adds --no-sandbox, or ELECTRON_DISABLE_SANDBOX is set, remove that and start Satellite again.\n\nOtherwise your system blocks the sandbox for an AppImage. On Ubuntu or Debian, install the deb from launchsatellite.com. On another system, allow unprivileged user namespaces.",
    );
  }
  failStart(new Error("It was started without its sandbox."));
}

function prepareHome(): string | undefined {
  let folder = process.env["SATELLITE_HOME"] ?? "";
  try {
    folder = satelliteHome();
    const home = prepareSatelliteHome(folder);
    app.setPath("userData", join(home, "app-data"));
    return home;
  } catch (error) {
    if (!underVerification()) {
      dialog.showErrorBox(
        "Satellite couldn't prepare its home",
        `Satellite keeps your projects and workspaces in ${folder} and couldn't make that folder ready, so it is quitting.\n\n${error instanceof Error ? error.message : String(error)}`,
      );
    }
    failStart(error);
    return undefined;
  }
}

function assemble(home: string): Parts {
  const last = createLastSessions(home);
  const ports = createPortBlocks(home);
  const terminalProcess = createTerminals(forkTerminals);
  const listening = startHookListener((launchId, event, sessionId) => {
    terminals.hookEvent(launchId, event, sessionId);
  }).catch((error: unknown) => {
    console.error(
      "Satellite could not listen for Claude Code's status, so sessions stay idle",
      error,
    );
    return undefined;
  });
  const watch = createWatch({ fork: forkWatcher });
  let stored: readonly StoredProject[] = [];
  let deckOpened = false;
  const watchAll = () => {
    watch.watchProjects(deckOpened ? [...stored, deckProject(home)] : stored);
  };
  const deckStore = (store: Projects["store"]) => withDeck(store, home);
  const projects = createProjects({
    home,
    chooseFolder,
    window: mainWindow,
    stopSessions: (folder) => sessionsInside.stopInside(folder),
    stopProject: async (projectId, folders) => {
      const [ended] = await Promise.all([
        terminals.stopProject(projectId),
        stopReads((folder) => folders.some((own) => samePath(own, folder))),
      ]);
      return ended;
    },
    recorded: (list, wasRead) => {
      stored = list;
      watchAll();
      if (!wasRead) return;
      const refs = [...list, deckProject(home)].flatMap((project) => [
        { projectId: project.id, workspace: "main" },
        ...project.workspaces.map(({ id }) => ({ projectId: project.id, workspace: id })),
      ]);
      void last.keepOnly(refs);
      void ports.keepOnly(refs);
    },
    forgetLook: (projectId) => looks.forget(projectId),
    forgetProfile: (projectId) => profiles.forgetProject(projectId),
    settleData: () => extensions.settleData(),
    forgetData: (projectId) => extensions.forgetProject(projectId),
  });
  const looks = createLooks({
    home,
    store: projects.store,
    knownIds: () => projects.knownIds(),
    chooseImage,
    window: mainWindow,
    cut: cutWithElectron,
  });
  const profiles = createProfileStore({
    home,
    store: projects.store,
    knownIds: () => projects.knownIds(),
    chooseFolder: chooseProfileFolder,
    window: mainWindow,
    yourFolders,
    forgetSessions: sessionForgetter(last),
  });
  const notices = createNotices({
    inFront: () => windowCountsInFront(windowInFront),
    subject: async (ref) => cloud.inbox.subject(ref) ?? noticeSubject(projects.store, ref),
    show: showNotice,
    setBadge: setAppBadge,
    open: ({ workspace, owner }) => {
      bringToFront();
      owner.emit("notices.open", { workspace });
    },
  });
  let needingSessions: readonly Needing[] = [];
  let needingPullRequests: readonly Needing[] = [];
  let needingCopies: readonly Needing[] = [];
  const tellNotices = () => {
    notices.update([...needingSessions, ...needingCopies, ...needingPullRequests]);
  };
  const agents = createSavedAgents({ home, confirm: askToConfirm });
  let kit: Promise<Kit> | undefined;
  const clone = createProjectClone({
    home,
    choose: (repository) => chooseCloneFolder(mainWindow(), repository),
    add: projects.add,
    hold: projects.hold,
    run: runTool,
  });
  const cloud = createCloudAccount({
    vercel: createVercel(home),
    settings: createCloudSettings(home),
    kit: () =>
      (kit ??= readFile(join(app.getAppPath(), "out/cloud/kit.mjs"))
        .then(packKit)
        .catch((error: unknown) => {
          kit = undefined;
          throw error;
        })),
    repositoryOf: async (projectId) =>
      readGithubRepository((await projects.store.project(projectId)).path),
    web: { folder: join(app.getAppPath(), "out/web"), isGuarded: isGuardedByVercel },
    check: checkVercel,
    openAddress: openInBrowser,
    onNeeding: (needing) => {
      needingCopies = needing;
      tellNotices();
    },
  });
  const terminals = createTerminalSessions({
    cloud: cloud.sessions,
    home,
    agents,
    folder: (ref) => sessionFolder(home, deckStore(projects.store), ref),
    environment: async (ref) =>
      workspaceOverlay(
        await sessionPlace(deckStore(projects.store), ref),
        await ports.blockOf(ref),
      ),
    listener: listening,
    last,
    terminals: terminalProcess,
    profiles: onYourSetup(profiles),
    foldersOf: async (projectId) => {
      const project = await projects.store.project(projectId).catch(() => undefined);
      if (project === undefined) return [];
      return [
        { key: "main", path: project.path },
        ...project.workspaces.map((workspace) => ({ key: workspace.id, path: workspace.path })),
      ];
    },
    onNeeding: (needing) => {
      needingSessions = needing;
      tellNotices();
    },
  });
  const pullRequests = createPullRequests({
    home,
    store: projects.store,
    sweepEveryMs: 60_000,
    onNeeding: (needing) => {
      needingPullRequests = needing;
      tellNotices();
    },
  });
  protectHome(home);
  const extensions = createExtensions({
    home,
    store: projects.store,
    watch,
    chooseFolder,
    window: mainWindow,
    trash: moveToTrash,
    profiles: onYourSetup(profiles),
    confirm: askToConfirm,
  });
  const processes = createProcesses({ roots: () => terminals.roots() });
  const changes = createChanges({
    home,
    store: projects.store,
    pullRequestBase: (workspace, branch) => pullRequests.baseOf(workspace, branch),
  });
  const files = createFiles({ home, store: deckStore(projects.store) });
  const stopReads = (covers: (folder: string) => boolean) =>
    Promise.all([
      changes.stopReads(covers),
      files.stopReads(covers),
      pullRequests.stopReads(covers),
    ]);
  const sessionsInside = {
    countInside: (folder: string) => terminals.sessionsInside.countInside(folder),
    lostInside: (folder: string) => terminals.sessionsInside.lostInside(folder),
    stopInside: async (folder: string) => {
      const [ended] = await Promise.all([
        terminals.sessionsInside.stopInside(folder),
        stopReads((at) => isInsidePath(folder, at) && !samePath(at, deckFolder(home))),
      ]);
      return ended;
    },
  };
  return {
    agents,
    changes,
    cloud,
    clone,
    deck: deckHandlers(home, () => {
      if (deckOpened) return;
      deckOpened = true;
      watchAll();
    }),
    extensions,
    files,
    home,
    interfaceFile: createInterfaceFile(home),
    last,
    listening,
    looks,
    notices,
    processes,
    profiles,
    projects,
    pullRequests,
    recorder: { flush: recordedLines },
    terminalProcess,
    terminals,
    watch,
    workspaces: workspaceHandlers({
      home,
      store: projects.store,
      sessions: sessionsInside,
      inFront: () => startedByDriver() || windowInFront(),
    }),
  };
}

prepareVerification();
const home = prepareHome();
const isRefused = startedWithoutSandbox();
const locked = home !== undefined && !isRefused && app.requestSingleInstanceLock();
const parts = home === undefined || !locked ? undefined : assemble(home);
if (parts !== undefined) {
  registerAppScheme();
  app.on("second-instance", (_event, argv) => {
    if (!argv.some((arg) => arg.includes(ptyKillAgent))) bringToFront();
  });
  start(parts).catch(failStart);
} else if (home !== undefined && isRefused) {
  refuseWithoutSandbox().catch(failStart);
} else if (home !== undefined) {
  app.exit(0);
}

app.on(
  "before-quit",
  createQuitGate(
    async () => {
      asking = true;
      try {
        const leave = parts === undefined || (await askToQuit(await quitFacts(parts), leavingAs));
        if (!leave) leavingAs = "quit";
        return leave;
      } finally {
        asking = false;
      }
    },
    () => settleForQuit(parts, quitBoundMs),
    () => {
      leaving = true;
      if (leavingAs === "restart" && updates !== undefined) updates.install();
      else app.quit();
    },
  ),
);

app.on("will-quit", () => {
  parts?.watch.stop();
  parts?.terminalProcess.end();
});

app.on("window-all-closed", () => {
  app.quit();
});
