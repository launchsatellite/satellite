import { join } from "node:path";
import { app, dialog, session } from "electron";
import type { InterfaceState } from "../shared/bridge-contract.ts";
import {
  ghMissingToStart,
  ghSignedOutToStart,
  ghTooOldToSignIn,
  ghTooOldToStart,
} from "../shared/profiles.ts";
import { createSavedAgents, type SavedAgents } from "./agents/saved-agents.ts";
import { registerBridge } from "./bridge/bridge-ipc.ts";
import { BridgeFailure } from "./bridge/registry.ts";
import { createChanges, type Changes } from "./changes/changes-handlers.ts";
import { protectHome } from "./changes/file-sides.ts";
import { createFiles, type Files } from "./files/files-handlers.ts";
import { noticeSubject } from "./inbox/notice-subject.ts";
import { createNotices, type Needing, type Notices } from "./inbox/notices.ts";
import { cutWithElectron } from "./looks/icon-image.ts";
import { createLooks, type Looks } from "./looks/project-looks.ts";
import { chooseFolder, chooseImage, chooseProfileFolder } from "./platform/folder-dialog.ts";
import { emptyOverlay, overlayLines, type Overlay } from "./profiles/profile-environment.ts";
import { overlayFor } from "./profiles/profile-overlay.ts";
import { accountCleanup, createProfileHandlers } from "./profiles/profile-handlers.ts";
import { createStatusReader } from "./profiles/profile-status.ts";
import { proveGithub, yourGithubRefusal } from "./profiles/gh-hosts.ts";
import { createProfileStore, type ProfileStore } from "./profiles/profile-store.ts";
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
import { forkTerminals } from "./platform/terminal-child.ts";
import { createTerminals, type Terminals } from "./platform/terminal-client.ts";
import { boundedCount } from "./processes/bounded-count.ts";
import { createProcesses, type Processes } from "./processes/processes-handlers.ts";
import { createProjects, shownFolder, type Projects } from "./projects/project-list.ts";
import { createPullRequests, type PullRequests } from "./pull-request/pull-request-reads.ts";
import { startHookListener, type HookListener } from "./sessions/hook-listener.ts";
import { createLastSessions, type LastSessions } from "./sessions/last-sessions.ts";
import { sessionFolder } from "./sessions/session-folder.ts";
import {
  createInterfaceFile,
  interfaceHandlers,
  type InterfaceFile,
} from "./state/interface-file.ts";
import { closeFactsHandlers } from "./terminal/close-facts.ts";
import { linkHandlers } from "./terminal/link-handlers.ts";
import {
  createTerminalSessions,
  quitBoundMs,
  type TerminalSessions,
} from "./terminal/terminal-sessions.ts";
import { checkCodexAlone, checkTools } from "./tools/tool-check.ts";
import {
  appOrigin,
  handleAppProtocol,
  registerAppScheme,
  rendererEntryUrl,
} from "./window/app-protocol.ts";
import { installAppMenu } from "./window/app-menu.ts";
import { hardenSession, hardenWebContents } from "./window/hardening.ts";
import {
  askToQuit,
  askToSaveAgent,
  bringToFront,
  createMainWindow,
  mainWindow,
  showTheme,
  windowInFront,
} from "./window/main-window.ts";
import { windowFrameHandlers } from "./window/window-frame.ts";
import { createWatch, type Watch } from "./watch/watch-service.ts";
import { forkWatcher } from "./watch/watcher-child.ts";
import { workspaceHandlers, type Workspaces } from "./workspaces/workspace-handlers.ts";
import { createQuitGate } from "./window/quit-gate.ts";
import type { QuitFacts } from "./window/quit-question.ts";
import { settleForQuit } from "./window/quit-settle.ts";
import { prepareVerification, startedByDriver, underVerification } from "./window/verification.ts";

function allowedOrigin(entryUrl: string): string {
  return entryUrl.startsWith(`${appOrigin}/`) ? appOrigin : new URL(entryUrl).origin;
}

interface Parts {
  agents: SavedAgents;
  changes: Changes;
  files: Files;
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

async function quitFacts({ terminals, processes }: Parts): Promise<QuitFacts> {
  const states = terminals.quitStates();
  if (states.sessions === 0) return { ...states, processes: 0 };
  const counted = await boundedCount(() => processes.count());
  return { ...terminals.quitStates(), processes: counted };
}

async function start({
  agents,
  changes,
  files,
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
  const applyInterface = (state: InterfaceState) => {
    showTheme(state.theme);
    notices.setEnabled(state.notifications);
  };
  applyInterface((await interfaceFile.load()).state);
  const entryUrl = rendererEntryUrl();
  installAppMenu();
  await hardenSession(session.defaultSession, entryUrl);
  hardenWebContents(entryUrl);
  handleAppProtocol(join(app.getAppPath(), "out/renderer"));
  const profileHandlers = createProfileHandlers(profiles);
  const statusReader = createStatusReader({ version: app.getVersion() });
  registerBridge(
    {
      "tools.check": checkTools,
      "tools.check-codex": checkCodexAlone,
      ...interfaceHandlers(interfaceFile, applyInterface, async () => {
        const recorded = await projects.store.list();
        return new Set(
          recorded.flatMap(({ id, workspaces }) => [
            `${id}/main`,
            ...workspaces.map((workspace) => `${id}/${workspace.id}`),
          ]),
        );
      }),
      ...agents.handlers,
      ...profileHandlers,
      "profiles.status": async ({ id, fresh }) => {
        if (id === null) return statusReader.read(null, emptyOverlay, fresh);
        const profile = await profiles.profile(id);
        return statusReader.read(id, await overlayFor(profile), fresh, profile.ghAccount);
      },
      "profiles.environment": async ({ id }) =>
        overlayLines(await overlayFor(await profiles.profile(id)), shownFolder),
      ...projects.handlers,
      ...looks.handlers,
      ...workspaces.handlers,
      ...terminals.handlers,
      ...closeFactsHandlers({
        closeState: (id, owner) => terminals.closeState(id, owner),
        countOf: (id) => processes.countOf(id),
      }),
      ...changes.handlers,
      ...files.handlers,
      ...pullRequests.handlers,
      ...processes.handlers,
      ...linkHandlers(),
      ...windowFrameHandlers,
      ...watch.handlers,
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
    recorded: (list) => {
      watch.watchProjects(list);
      void last.keepOnly(
        list.flatMap((project) => [
          { projectId: project.id, workspace: "main" },
          ...project.workspaces.map(({ id }) => ({ projectId: project.id, workspace: id })),
        ]),
      );
    },
    forgetLook: (projectId) => looks.forget(projectId),
    forgetProfile: (projectId) => profiles.forgetProject(projectId),
  });
  const looks = createLooks({
    home,
    store: projects.store,
    chooseImage,
    window: mainWindow,
    cut: cutWithElectron,
  });
  const profiles = createProfileStore({
    home,
    store: projects.store,
    chooseFolder: chooseProfileFolder,
    window: mainWindow,
    yourFolders,
    accounts: accountCleanup({
      last,
      store: projects.store,
      stopReads: (covers) => pullRequests.stopReads(covers),
    }),
  });
  const overlayOf = async (projectId: string): Promise<Overlay> =>
    overlayFor(await profiles.profileOf(projectId), {
      tooOld: ghTooOldToStart,
      missing: ghMissingToStart,
      signedOut: ghSignedOutToStart,
    });
  const notices = createNotices({
    inFront: () => windowCountsInFront(windowInFront),
    subject: (ref) => noticeSubject(projects.store, ref),
    show: showNotice,
    setBadge: setAppBadge,
    open: ({ workspace, owner }) => {
      bringToFront();
      owner.emit("notices.open", { workspace });
    },
  });
  let needingSessions: readonly Needing[] = [];
  let needingPullRequests: readonly Needing[] = [];
  const agents = createSavedAgents({ home, confirm: askToSaveAgent });
  const terminals = createTerminalSessions({
    home,
    agents,
    folder: (ref) => sessionFolder(home, projects.store, ref),
    listener: listening,
    last,
    terminals: terminalProcess,
    overlayOf,
    claudeFolderOf: async (projectId) =>
      (await profiles.profileOf(projectId))?.parts.claude ?? null,
    signInProfile: async (id, tool) => {
      const profile = await profiles.profile(id);
      const overlay = await overlayFor(
        profile,
        tool === "gh" ? { tooOld: ghTooOldToSignIn } : undefined,
      );
      const refusal = tool === "gh" ? await yourGithubRefusal((await yourFolders()).gh) : undefined;
      if (refusal !== undefined) throw new BridgeFailure("refused", refusal);
      return { profile, overlay };
    },
    signedIn: async (id, tool, folder) => {
      if (tool !== "gh") return;
      const ticket = profiles.githubTicket(id, folder);
      const profile = await profiles.profile(id);
      if (profile.parts.gh !== folder) return;
      const login = await proveGithub(await overlayFor(profile), folder);
      await profiles.recordGithub(id, folder, login, ticket);
    },
    onNeeding: (needing) => {
      needingSessions = needing;
      notices.update([...needingSessions, ...needingPullRequests]);
    },
  });
  const pullRequests = createPullRequests({
    home,
    store: projects.store,
    overlayOf,
    sweepEveryMs: 60_000,
    onNeeding: (needing) => {
      needingPullRequests = needing;
      notices.update([...needingSessions, ...needingPullRequests]);
    },
  });
  protectHome(home);
  const processes = createProcesses({ roots: () => terminals.roots() });
  const changes = createChanges({ home, store: projects.store });
  const files = createFiles({ home, store: projects.store });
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
        stopReads((at) => isInsidePath(folder, at)),
      ]);
      return ended;
    },
  };
  return {
    agents,
    changes,
    files,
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
      overlayOf,
    }),
  };
}

prepareVerification();
const home = prepareHome();
const locked = home !== undefined && app.requestSingleInstanceLock();
const parts = home === undefined || !locked ? undefined : assemble(home);
if (parts !== undefined) {
  registerAppScheme();
  app.on("second-instance", (_event, argv) => {
    if (!argv.some((arg) => arg.includes(ptyKillAgent))) bringToFront();
  });
  start(parts).catch(failStart);
} else if (home !== undefined) {
  app.exit(0);
}

app.on(
  "before-quit",
  createQuitGate(
    async () => parts === undefined || askToQuit(await quitFacts(parts)),
    () => settleForQuit(parts, quitBoundMs),
    () => {
      leaving = true;
      app.quit();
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
