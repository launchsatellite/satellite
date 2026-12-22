import { isDeck } from "../../shared/deck.ts";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import {
  bridgeLimits,
  type CustomAgentId,
  type SessionEnding,
  type SessionStatus,
  type TurnFailure,
  type WorkspaceRef,
} from "../../shared/bridge-contract.ts";
import { agentNames } from "../../shared/agent-names.ts";
import {
  answersQuestion,
  declinesQuestion,
  interruptsTurn,
  keyHeard,
} from "../../shared/heard-keys.ts";
import { needsYou } from "../../shared/needs-you.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { messageWord } from "../agents/agent-question.ts";
import { customStart, runsRequest, shortWord } from "../agents/custom-launch.ts";
import type { SavedAgents } from "../agents/saved-agents.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import type { BridgeHandlers, BridgeOwner } from "../bridge/registry.ts";
import type { Needing } from "../inbox/notices.ts";
import { isInsidePath, samePath } from "../platform/paths.ts";
import { ptyConnectBoundMs, treeKillBoundMs } from "../platform/process-tree.ts";
import {
  endHeld,
  isGone,
  steadyMs,
  type Hold,
  type LostProcess,
} from "../platform/session-process.ts";
import type { Terminal, Terminals } from "../platform/terminal-client.ts";
import { findProgram, nameInCopy, wordThatRunsRequest } from "../platform/saved-program.ts";
import { windowsPty } from "../platform/windows-pty.ts";
import {
  applyOverlay,
  emptyOverlay,
  profileOverlay,
  type Overlay,
} from "../profiles/profile-environment.ts";
import type { HeardKey, SessionOpen } from "../../cloud/kit-calls.ts";
import type { ProfileStore } from "../profiles/profile-store.ts";
import type { ProfileTool } from "../../shared/profiles.ts";
import {
  childEnvironment,
  claudeEnvironment,
  resolveTool,
  toolEnvironment,
  type ResolvedCommand,
} from "../platform/tools.ts";
import { userShell } from "../platform/user-shell.ts";
import { claudeArgs, hookSettings, type ClaudeStart } from "../sessions/claude-launch.ts";
import type { HookListener } from "../sessions/hook-listener.ts";
import type { LastSessions } from "../sessions/last-sessions.ts";
import type { RunningRoot } from "../processes/processes-handlers.ts";
import { launchableClaude, launchableCodex, launchableGrok } from "../tools/tool-check.ts";
import { codexArgs } from "../sessions/codex-launch.ts";
import { grokArgs } from "../sessions/grok-launch.ts";
import {
  createReportReader,
  supportReply,
  type ReportedStatus,
} from "../sessions/status-reports.ts";
import { drivenByVerify } from "../window/verification.ts";
import {
  mainThread,
  nextState,
  primaryClick,
  type SessionEvent,
  type SessionState,
  type ToolPlace,
} from "../sessions/session-status.ts";
import {
  allRested,
  placed,
  rested,
  workPlaces,
  workspaceAt,
  type AgentWork,
} from "../sessions/agent-work.ts";
import type { WorkspaceFolder } from "../workspaces/worktree-nesting.ts";
import {
  removeSettingsFile,
  sweepSettingsFiles,
  writeSettingsFile,
} from "../sessions/settings-files.ts";

type TerminalHandlers = Pick<
  BridgeHandlers,
  | "sessions.resumable"
  | "terminal.start"
  | "terminal.write"
  | "terminal.resize"
  | "terminal.close"
  | "terminal.ack"
>;
type StartRequest = Parameters<BridgeHandlers["terminal.start"]>[0];
type CloudRequest = Exclude<StartRequest, { program: "sign-in" | "cloud-base" }>;

export interface WorkspaceSessions {
  countInside(folder: string): number;
  lostInside(folder: string): Promise<boolean>;
  stopInside(folder: string): Promise<boolean>;
}
export interface CloudSessions {
  isCopy(projectId: string): boolean;
  open(copy: string, call: SessionOpen): Promise<string[]>;
  openBase(isClosed: () => boolean): Promise<{ args: string[]; close: () => void }>;
  status(copy: string, id: string): SessionStatus | undefined;
  heard(copy: string, id: string, name: HeardKey): Promise<void>;
}
export interface TerminalSessions {
  handlers: TerminalHandlers;
  sessionsInside: WorkspaceSessions;
  stopProject(projectId: string): Promise<boolean>;
  hookEvent(launchId: string, event: SessionEvent, sessionId: string | null): void;
  dismiss(id: string, owner: BridgeOwner): void;
  roots(): RunningRoot[];
  closeState(id: string, owner: BridgeOwner): { midTask: boolean; unseen: boolean } | undefined;
  quitStates(): { sessions: number; midTask: number; unseen: number; lost: number };
  closeAll(): Promise<void>;
}
interface TerminalOptions {
  home: string;
  folder: (ref: WorkspaceRef) => Promise<string>;
  environment: (ref: WorkspaceRef) => Promise<Overlay>;
  listener: Promise<HookListener | undefined>;
  last: LastSessions;
  agents: Pick<SavedAgents, "get">;
  terminals: Terminals;
  onNeeding: (needing: readonly Needing[]) => void;
  profiles: Pick<ProfileStore, "profile" | "profileOf">;
  cloud: CloudSessions;
  foldersOf?: (projectId: string) => Promise<readonly WorkspaceFolder[]>;
}
interface WorkTrack {
  work: AgentWork;
  queue: Promise<void>;
  timer?: NodeJS.Timeout | undefined;
  waiting: boolean;
}
interface Launch {
  readonly command: ResolvedCommand;
  readonly args: string[];
  readonly prompted: boolean;
}
interface SessionCore {
  readonly id: string;
  readonly agent: CustomAgentId | undefined;
  readonly owner: BridgeOwner;
  readonly resumed: boolean;
  readonly firstMessage: string | undefined;
  readonly finished: PromiseWithResolvers<void>;
  readonly waitOver: PromiseWithResolvers<void>;
  waitedOut: boolean;
  lost: boolean;
  hold?: Hold;
  cwd?: string;
  sessionId?: string;
  launchId?: string;
  hooks?: HookListener;
  settingsFile?: string;
  released?: Promise<void>;
  pty?: Terminal | undefined;
  killing?: Promise<void>;
  state: SessionState;
  shown: SessionStatus;
  shownFailure: TurnFailure | null;
  shownHooksOff: boolean;
  shownReported: boolean;
  statusTimer?: NodeJS.Timeout;
  quietTimer?: NodeJS.Timeout;
  hooked: boolean;
  hooksOff: boolean;
  reported: boolean;
  report?: ReportedStatus | undefined;
  reportTimer?: NodeJS.Timeout | undefined;
  typed: boolean;
  dismissed?: boolean;
  pressedAt?: string;
  submittedAt?: number;
  prompted?: boolean;
  startedAt: number;
  outputAt: number;
  writesFreeAt: number;
  writeWaiting: boolean;
  ended: boolean;
  endedBySatellite: boolean;
  closedByPage: boolean;
}
interface WorkspaceSession extends SessionCore {
  readonly program: Exclude<StartRequest["program"], "sign-in" | "cloud-github" | "cloud-base">;
  readonly workspace: WorkspaceRef;
  claudeFolder?: string | null;
}
interface SignInSession extends SessionCore {
  readonly program: "sign-in";
  readonly profile: string;
  readonly tool: ProfileTool;
}
interface CloudSession extends SessionCore {
  readonly program: "cloud-github" | "cloud-session";
  readonly copy: string;
  readonly request: CloudRequest;
}
interface BaseSession extends SessionCore {
  readonly program: "cloud-base";
}
type Session = WorkspaceSession | SignInSession | CloudSession | BaseSession;

const programNames = {
  ...agentNames,
  custom: "A custom agent",
  shell: "A terminal's shell",
  "sign-in": "A sign-in",
  "cloud-github": "A cloud copy's sign-in",
  "cloud-session": "A cloud copy's session",
  "cloud-base": "The base sandbox's terminal",
};
const startFailures = {
  claude:
    "Claude Code couldn't start. Nothing in your project changed. Start it again, and reinstall Claude Code if it keeps failing.",
  codex:
    "Codex couldn't start. Nothing in your project changed. Start it again, and reinstall Codex if it keeps failing.",
  grok: "Grok Build couldn't start. Nothing in your project changed. Start it again, and reinstall Grok Build if it keeps failing.",
  custom:
    "That agent couldn't start. Nothing in your project changed. Check its command in Settings, then start it again.",
  shell: "The terminal couldn't start. Nothing in your project changed. Try opening it again.",
  "sign-in": "The sign-in couldn't start. Nothing in the profile changed. Try it again.",
  "cloud-github": "The sign-in couldn't start. Nothing in the copy changed. Try it again.",
  "cloud-session": "That session couldn't open. Nothing in the copy changed. Try it again.",
  "cloud-base": "The base sandbox's terminal couldn't open. Try it again.",
};
const logins: Readonly<Record<ProfileTool, readonly string[]>> = {
  claude: ["auth", "login"],
  codex: ["login"],
};
const statusGapMs = 100;
const workGapMs = 500;
const pasteStart = "\u001b[200~";
export const interruptQuietMs = 3000;
export const hooksOffAfterMs = 8000;
export const outputGapMs = 1500;
export const writeCharsPerSecond = 1_048_576;
const writesTooFast = "Satellite is still typing the last paste. Wait a moment, then paste again.";
export const exitGraceMs = 1000;
export const failedResumeMs = 10_000;
const killBoundMs = ptyConnectBoundMs + treeKillBoundMs + 250;
const stopBoundMs = killBoundMs + exitGraceMs + 250;
const holdSaveMs = 1500;
export const quitBoundMs = stopBoundMs + 500 + holdSaveMs;
export const startWaitMs = 10_000;
export const endHeldAfterMs = [1000, 10_000];
const heldSentence =
  "Satellite can't confirm that Claude Code's last session here ended, so it won't resume it yet.";

function answered(act: () => void): Promise<Record<string, never>> {
  return Promise.resolve().then(() => {
    act();
    return {};
  });
}

function endingOf(session: Session, exitCode: number, signal: number | undefined): SessionEnding {
  const started = session.pty?.pid !== 0;
  const codeFails = exitCode !== 0 && (session.program !== "shell" || !started);
  const failed = codeFails || signal !== undefined;
  if (!failed || session.endedBySatellite) return "ended";
  const soon = performance.now() - session.startedAt <= failedResumeMs;
  const refused = started && signal === undefined && soon;
  return refused && session.resumed && session.hooks !== undefined && !session.hooked
    ? "resume-failed"
    : "unexpected";
}

function lostProcessOf({ pid, host, before, after }: Terminal): LostProcess {
  return { pid, host, before, after, lost: Date.now(), timer: steadyMs() };
}

function holdOf({ pty, sessionId, cwd }: Session): Hold | undefined {
  if (pty === undefined || sessionId === undefined || cwd === undefined) return undefined;
  return { ...lostProcessOf(pty), launch: pty.launch, sessionId, folder: cwd };
}

function readsReports(program: Session["program"]): boolean {
  return program === "codex" || program === "grok" || program === "custom";
}

function answersSupport(program: Session["program"]): boolean {
  return (program === "grok" || program === "custom") && process.platform !== "win32";
}

function reportedStatus({ reported, report, state }: Session) {
  return report ?? (reported ? state.status : "unseen");
}

function isMidTask(session: Session): boolean {
  const { program, hooks, hooksOff, state } = session;
  const hooked = hooks !== undefined && !hooksOff;
  const status = readsReports(program) ? reportedStatus(session) : hooked ? state.status : "unseen";
  return status !== "unseen" && (status === "working" || needsYou(status));
}

function isUnseen(session: Session): boolean {
  const { program, hooks, hooksOff, pty } = session;
  const unhooked = program === "claude" && (hooks === undefined || hooksOff);
  const unreported = readsReports(program) && reportedStatus(session) === "unseen";
  return unhooked || unreported || pty?.before === null;
}

function isInCloud(session: Session): session is CloudSession {
  return session.program === "cloud-github" || session.program === "cloud-session";
}

function isInWorkspace(session: Session): session is WorkspaceSession {
  return session.program !== "sign-in" && session.program !== "cloud-base" && !isInCloud(session);
}

function cloudCall(request: CloudRequest, command: SessionOpen["command"]): SessionOpen {
  if (request.program === "cloud-github") {
    const call = { id: request.copy, program: "github", agent: null, workspace: "main" } as const;
    return { ...call, command: null, firstMessage: null };
  }
  const { id, program, workspace } = request;
  return {
    ...{ id, program, command, workspace: workspace.workspace },
    agent: program === "custom" ? request.agent : program === "shell" ? null : program,
    firstMessage: "firstMessage" in request ? (request.firstMessage ?? null) : null,
  };
}

function isEnded(session: Session): boolean {
  return session.ended;
}

function hookUrl(port: number, launchId: string): string {
  return `http://127.0.0.1:${String(port)}/hook/${launchId}`;
}

export function createTerminalSessions({
  home,
  folder,
  environment,
  listener,
  last,
  agents,
  terminals,
  onNeeding,
  profiles,
  cloud,
  foldersOf,
}: TerminalOptions): TerminalSessions {
  const sessions = new Map<string, Session>();
  const unsettled = new Set<Session>();
  const running = new Set<Session>();
  const launches = new Map<string, WorkspaceSession>();
  let promptCount = 0;
  const recordedPrompt = new Map<string, number>();
  const watchedOwners = new WeakSet<BridgeOwner>();
  const goneOwners = new WeakSet<BridgeOwner>();
  let sweeping: Promise<void> | undefined;
  let closed = false;
  let stopping: Promise<void> | undefined;

  const stopListenerOnceIdle = () => {
    if (!closed || running.size > 0) return Promise.resolve();
    stopping ??= listener.then((hooks) => hooks?.stop());
    return stopping;
  };

  const showStatus = (session: Session) => {
    if (!isInWorkspace(session)) return;
    if (session.closedByPage || session.statusTimer !== undefined) return;
    const failure = session.state.failure ?? null;
    if (
      session.shown === session.state.status &&
      session.shownFailure === failure &&
      session.shownHooksOff === session.hooksOff &&
      session.shownReported === session.reported
    ) {
      return;
    }
    session.shown = session.state.status;
    session.shownFailure = failure;
    session.shownHooksOff = session.hooksOff;
    session.shownReported = session.reported;
    session.owner.emit("sessions.status", {
      id: session.id,
      status: session.shown,
      failure,
      hooksOff: session.shownHooksOff,
      reported: session.shownReported,
    });
    session.statusTimer = setTimeout(() => {
      session.statusTimer = undefined;
      showStatus(session);
    }, statusGapMs);
  };

  const tellNeeding = () => {
    onNeeding(
      [...sessions.values()].flatMap((session) =>
        !session.ended &&
        session.dismissed !== true &&
        session.program !== "shell" &&
        isInWorkspace(session) &&
        needsYou(session.state.status)
          ? [{ workspace: session.workspace, owner: session.owner, reason: session.program }]
          : [],
      ),
    );
  };

  const tracks = new WeakMap<WorkspaceSession, WorkTrack>();

  const showWork = (session: WorkspaceSession, track: WorkTrack) => {
    if (track.timer !== undefined) {
      track.waiting = true;
      return;
    }
    track.waiting = false;
    session.owner.emit("sessions.work", { id: session.id, places: workPlaces(track.work) });
    track.timer = setTimeout(() => {
      track.timer = undefined;
      if (track.waiting) showWork(session, track);
    }, workGapMs);
  };

  const changeWork = (
    session: WorkspaceSession,
    track: WorkTrack,
    change: (work: AgentWork) => AgentWork,
  ) => {
    const next = change(track.work);
    if (next === track.work) return;
    track.work = next;
    showWork(session, track);
  };

  const placeAgent = async (
    session: WorkspaceSession,
    track: WorkTrack,
    agent: string,
    place: ToolPlace,
  ) => {
    const folders = await (foldersOf?.(session.workspace.projectId) ?? []);
    const found = workspaceAt(folders, session.workspace.workspace, place.path);
    if (session.ended) return;
    if (found === undefined) {
      changeWork(session, track, (work) => rested(work, agent, Date.now()));
      return;
    }
    const file = place.named ? found.file : null;
    changeWork(session, track, (work) => placed(work, agent, found.workspace, file, Date.now()));
  };

  const followWork = (session: Session, event: SessionEvent) => {
    if (session.program !== "claude") return;
    let track = tracks.get(session);
    if (track === undefined) {
      if (event.name !== "PostToolUse" && event.name !== "PostToolUseFailure") return;
      track = { work: new Map(), queue: Promise.resolve(), waiting: false };
      tracks.set(session, track);
    }
    const known = track;
    const step = async () => {
      switch (event.name) {
        case "PostToolUse":
        case "PostToolUseFailure":
          if (event.place !== undefined && event.agent !== null) {
            await placeAgent(session, known, event.agent, event.place);
          }
          return;
        case "SubagentStop":
          if (event.agent !== null) {
            const { agent } = event;
            changeWork(session, known, (work) => rested(work, agent, Date.now()));
          }
          return;
        case "Stop":
          changeWork(session, known, (work) => rested(work, mainThread, Date.now()));
          return;
        case "StopFailure":
        case "Interrupt":
        case "Interrupted":
        case "Exit":
          changeWork(session, known, (work) => allRested(work, Date.now()));
          return;
        default:
          return;
      }
    };
    known.queue = known.queue.then(step).catch((error: unknown) => {
      console.error("An agent's place could not be followed", error);
    });
  };

  const move = (session: Session, event: SessionEvent) => {
    followWork(session, event);
    session.state = nextState(session.state, event);
    if (!needsYou(session.state.status)) session.dismissed = false;
    tellNeeding();
    showStatus(session);
  };

  const showReport = (session: Session) => {
    const { report } = session;
    if (report === undefined || session.reportTimer !== undefined || session.ended) return;
    session.report = undefined;
    session.reported = report !== "unseen";
    const status = report === "unseen" ? "idle" : report;
    if (session.state.status !== status) move(session, { name: "Reported", status });
    else showStatus(session);
    session.reportTimer = setTimeout(() => {
      session.reportTimer = undefined;
      showReport(session);
    }, statusGapMs);
  };

  const awaitQuiet = (session: Session) => {
    clearTimeout(session.quietTimer);
    session.quietTimer = setTimeout(() => {
      session.quietTimer = undefined;
      if (session.ended || session.state.status !== "working") return;
      if (performance.now() - session.outputAt < interruptQuietMs) awaitQuiet(session);
      else move(session, { name: "Interrupted" });
    }, interruptQuietMs);
  };

  const heardKeys = (session: Session, data: string) => {
    if (!session.hooked && data === "\r" && session.typed) {
      session.submittedAt = performance.now();
      session.outputAt = session.submittedAt;
    }
    session.typed = data !== "\r" && (!data.startsWith("\u001b") || data.startsWith(pasteStart));
    const click = primaryClick(data);
    const clicked = click?.pressed === false && click.cell === session.pressedAt;
    session.pressedAt = click?.pressed === true ? click.cell : undefined;
    const { status } = session.state;
    if (status === "needs-you" && declinesQuestion(data)) move(session, { name: "DeclineKey" });
    else if (status === "needs-you" && (answersQuestion(data) || clicked)) {
      move(session, { name: "AnswerKey" });
    } else if (status === "working" && interruptsTurn(data)) awaitQuiet(session);
  };

  const heardOutput = (session: Session) => {
    const now = performance.now();
    if (session.prompted === true && !session.hooked && session.submittedAt === undefined) {
      session.submittedAt = now;
      session.outputAt = now;
    }
    const since = session.submittedAt;
    if (since !== undefined && !session.hooked) {
      if (now - session.outputAt > outputGapMs) session.submittedAt = undefined;
      else if (now - since >= hooksOffAfterMs) {
        session.submittedAt = undefined;
        session.prompted = false;
        session.hooksOff = true;
        showStatus(session);
      }
    }
    session.outputAt = now;
  };

  const paced = async (session: Session, chars: number) => {
    if (session.writeWaiting) throw new BridgeFailure("limit", writesTooFast);
    const now = performance.now();
    session.writesFreeAt =
      Math.max(session.writesFreeAt, now) + (chars / writeCharsPerSecond) * 1000;
    const wait = session.writesFreeAt - now - 1000;
    if (wait <= 0) return;
    session.writeWaiting = true;
    await delay(wait);
    session.writeWaiting = false;
  };

  const release = (session: Session) => {
    session.released ??= (async () => {
      if (session.launchId !== undefined) {
        session.hooks?.close(session.launchId);
        launches.delete(session.launchId);
      }
      if (session.settingsFile !== undefined) {
        await removeSettingsFile(session.settingsFile).catch((error: unknown) => {
          console.error("A session's settings file could not be removed", error);
        });
      }
    })();
    return session.released;
  };

  const settle = (session: Session) => {
    unsettled.delete(session);
    session.finished.resolve();
  };

  const settled = (ending: readonly Session[]) =>
    Promise.race([
      Promise.all(
        ending.map(({ finished, killing, waitOver }) =>
          Promise.race([waitOver.promise, Promise.all([finished.promise, killing])]),
        ),
      ),
      delay(stopBoundMs),
    ]);

  const stopWaiting = (session: Session) => {
    session.waitedOut = true;
    session.waitOver.resolve();
  };

  const placeOf = ({ projectId, workspace }: WorkspaceRef) => `${projectId}/${workspace}`;

  const forgetPrompts = (session: Session) => {
    if (!isInWorkspace(session)) return;
    const place = placeOf(session.workspace);
    const open = [...running].some(
      (other) => isInWorkspace(other) && placeOf(other.workspace) === place,
    );
    if (!open) recordedPrompt.delete(place);
  };

  const freeGone = () => {
    for (const session of running) {
      if (!session.waitedOut || session.pty === undefined || !isGone(session.pty.pid)) continue;
      settle(session);
      if (!session.lost) {
        void exited(session, 1, undefined);
        continue;
      }
      running.delete(session);
      forgetPrompts(session);
      if (session.hold !== undefined) void last.release(session.hold.launch);
      void stopListenerOnceIdle();
    }
  };

  const end = (id: string, session: Session) => {
    if (sessions.get(id) === session) sessions.delete(id);
    if (session.ended) return;
    session.ended = true;
    clearTimeout(session.quietTimer);
    clearTimeout(session.reportTimer);
    tellNeeding();
    session.endedBySatellite = true;
    const killing = session.pty?.kill();
    if (killing === undefined) return;
    session.killing = killing;
    const answered = Promise.race([killing.then(() => true), delay(killBoundMs, false)]);
    void answered.then(async (inTime) => {
      if (inTime) await delay(exitGraceMs);
      await release(session);
      if (inTime && !session.lost) settle(session);
      stopWaiting(session);
    });
  };

  const alive = () =>
    new Set([...running, ...[...unsettled].filter((session) => session.pty === undefined)]);

  const inside = (folder: string) =>
    [...alive()].filter(
      (session) =>
        isInWorkspace(session) &&
        !isDeck(session.workspace.projectId) &&
        session.cwd !== undefined &&
        isInsidePath(folder, session.cwd),
    );

  const stop = async (stopping: readonly Session[]) => {
    for (const session of stopping) end(session.id, session);
    await settled(stopping);
    freeGone();
  };

  const holds = (sessionId: string) =>
    [...alive()].some((session) => session.sessionId === sessionId);

  const untilEnded = async (sessionId: string) => {
    const holding = [...alive()].filter((session) => session.sessionId === sessionId);
    if (holding.length > 0 && holding.every((session) => session.ended)) await settled(holding);
  };

  const stillHeld = (saved: readonly Hold[]) =>
    saved.filter(({ launch, pid }) => {
      const gone = isGone(pid);
      if (gone) void last.release(launch);
      return !gone;
    });

  const unconfirmed = (sessionId: string, saved: readonly Hold[]): number[] => {
    freeGone();
    const left = stillHeld(saved);
    const waited = [...running].filter(
      (session) => session.waitedOut && session.sessionId === sessionId,
    );
    return [...left.map(({ pid }) => pid), ...waited.map(({ pty }) => pty?.pid ?? 0)];
  };

  const tellExit = (session: Session, exitCode: number, ending: SessionEnding) => {
    if (!session.closedByPage) {
      session.owner.emit("terminal.exit", { id: session.id, exitCode, ending });
    }
  };

  const held = (id: string, owner: BridgeOwner): Session => {
    const session = sessions.get(id);
    if (session?.owner !== owner) {
      throw new BridgeFailure("not-found", "That terminal is not running.");
    }
    return session;
  };

  const watch = (owner: BridgeOwner) => {
    if (watchedOwners.has(owner)) return;
    watchedOwners.add(owner);
    owner.onGone(() => {
      goneOwners.add(owner);
      for (const [id, session] of sessions) if (session.owner === owner) end(id, session);
    });
  };

  const startOf = async (session: WorkspaceSession): Promise<ClaudeStart> => {
    if (!session.resumed) {
      session.sessionId = randomUUID();
      return { kind: "new", sessionId: session.sessionId, firstMessage: session.firstMessage };
    }
    const recorded = await last.get(session.workspace);
    if (recorded === undefined) {
      throw new BridgeFailure("not-found", "There's no session to resume here. Start a new one.");
    }
    await untilEnded(recorded);
    const saved = await last.held(recorded);
    if (unconfirmed(recorded, saved).length > 0) throw new BridgeFailure("refused", heldSentence);
    if (holds(recorded)) {
      throw new BridgeFailure("refused", "That session is already open in another tab.");
    }
    session.sessionId = recorded;
    return { kind: "resume", sessionId: recorded };
  };

  const prepareHooks = async (
    session: WorkspaceSession,
    version: string | undefined,
  ): Promise<string | undefined> => {
    const hooks = await listener;
    if (hooks === undefined) return undefined;
    const launchId = randomUUID();
    const secret = hooks.open(launchId);
    session.hooks = hooks;
    session.launchId = launchId;
    launches.set(launchId, session);
    sweeping ??= sweepSettingsFiles(home).catch((error: unknown) => {
      console.error("Leftover session settings files could not be swept", error);
    });
    await sweeping;
    session.settingsFile = await writeSettingsFile(
      home,
      launchId,
      hookSettings(hookUrl(hooks.port, launchId), secret, version),
    );
    return session.settingsFile;
  };

  const showStopped = (session: Session) => {
    if (sessions.get(session.id) === session) sessions.delete(session.id);
    session.ended = true;
    clearTimeout(session.quietTimer);
    clearTimeout(session.reportTimer);
    followWork(session, { name: "Exit" });
    session.state = nextState(session.state, { name: "Exit" });
    tellNeeding();
    clearTimeout(session.statusTimer);
    session.statusTimer = undefined;
    showStatus(session);
  };

  const endSurvivor = async (session: Session, left: LostProcess) => {
    for (const after of endHeldAfterMs) {
      await delay(Math.max(0, after - (steadyMs() - left.timer)));
      if (!running.has(session)) return;
      await endHeld(left);
      freeGone();
    }
  };

  const lost = (session: Session) => {
    if (!running.has(session) || session.pty === undefined) return;
    const hold = holdOf(session);
    const left = hold ?? lostProcessOf(session.pty);
    session.lost = true;
    unsettled.add(session);
    showStopped(session);
    stopWaiting(session);
    void release(session);
    clearTimeout(session.statusTimer);
    tellExit(session, 1, session.endedBySatellite ? "ended" : "unexpected");
    if (hold !== undefined) {
      session.hold = hold;
      void last.hold(hold);
    }
    if (left.after !== null) void endSurvivor(session, left);
  };

  const exited = async (session: Session, exitCode: number, signal: number | undefined) => {
    if (!running.delete(session)) return;
    forgetPrompts(session);
    showStopped(session);
    await release(session);
    if (session.pty?.pid === 0 && !session.endedBySatellite) {
      console.error(`${programNames[session.program]} could not start`, exitCode);
    }
    const ending = endingOf(session, exitCode, signal);
    if (ending === "resume-failed" && isInWorkspace(session) && session.sessionId !== undefined) {
      await last.forget(session.workspace, session.sessionId);
    }
    clearTimeout(session.statusTimer);
    tellExit(session, exitCode, ending);
    settle(session);
    await stopListenerOnceIdle();
  };

  const openBeside = (session: WorkspaceSession) =>
    [...alive()].filter(
      (other) =>
        isInWorkspace(other) &&
        other.program === session.program &&
        other.agent === session.agent &&
        other.id !== session.id &&
        other.workspace.projectId === session.workspace.projectId &&
        other.workspace.workspace === session.workspace.workspace,
    );

  const refuseOpenResume = async (session: WorkspaceSession, cwd: string, name: string) => {
    const before = openBeside(session);
    if (before.length > 0 && before.every(isEnded)) await settled(before);
    const saved = await last.held();
    freeGone();
    const left = openBeside(session);
    if (left.some((other) => !other.ended)) {
      throw new BridgeFailure(
        "refused",
        `A ${name} session is already open in this workspace. Close it, then resume.`,
      );
    }
    const held = stillHeld(saved.filter((hold) => samePath(hold.folder, cwd)));
    if (left.length > 0 || held.length > 0) {
      throw new BridgeFailure(
        "refused",
        `Satellite can't confirm that an earlier session here ended, so it won't resume ${name} yet. Try again in a moment, or start a new session.`,
      );
    }
  };

  const codexLaunch = async (
    session: WorkspaceSession,
    cwd: string,
  ): Promise<Launch | undefined> => {
    if (session.resumed) await refuseOpenResume(session, cwd, agentNames.codex);
    const command = await resolveTool("codex", { lookAgain: true });
    if (command === undefined) {
      throw new BridgeFailure(
        "tool-missing",
        "Satellite can't find Codex. Install it, then start it again.",
      );
    }
    const installed = await launchableCodex(command);
    if (installed.state === "too-old") {
      throw new BridgeFailure(
        "tool-missing",
        `Codex ${installed.version} is older than the ${installed.minimum} Satellite needs. Update it, then start it again.`,
      );
    }
    if (isEnded(session)) return undefined;
    session.sessionId = randomUUID();
    const { firstMessage } = session;
    return {
      command,
      args: codexArgs(session.resumed ? { kind: "resume" } : { kind: "new", firstMessage }),
      prompted: false,
    };
  };

  const grokLaunch = async (session: WorkspaceSession): Promise<Launch | undefined> => {
    if (session.resumed) {
      throw new BridgeFailure(
        "invalid-request",
        "Grok Build lists its recent sessions when it starts. Start it, then pick one there.",
      );
    }
    const command = await resolveTool("grok", { lookAgain: true });
    if (command === undefined) {
      throw new BridgeFailure(
        "tool-missing",
        "Satellite can't find Grok Build. Install it, then start it again.",
      );
    }
    const installed = await launchableGrok(command);
    if (installed.state === "too-old") {
      throw new BridgeFailure(
        "tool-missing",
        `Grok Build ${installed.version} is older than the ${installed.minimum} Satellite needs. Update it, then start it again.`,
      );
    }
    if (isEnded(session)) return undefined;
    session.sessionId = randomUUID();
    return { command, args: grokArgs(session.firstMessage), prompted: false };
  };

  const claudeLaunch = async (session: WorkspaceSession): Promise<Launch | undefined> => {
    const start = await startOf(session);
    const command = await resolveTool("claude", { lookAgain: true });
    if (command === undefined) {
      throw new BridgeFailure(
        "tool-missing",
        "Satellite can't find Claude Code. Install it, then start it again.",
      );
    }
    const installed = await launchableClaude(command);
    if (installed.state === "too-old") {
      throw new BridgeFailure(
        "tool-missing",
        `Claude Code ${installed.version} is older than the ${installed.minimum} Satellite needs. Update it, then start it again.`,
      );
    }
    if (isEnded(session)) return undefined;
    const version = installed.state === "ready" ? installed.version : undefined;
    const settingsFile = await prepareHooks(session, version);
    return {
      command,
      args: claudeArgs(start, settingsFile),
      prompted: start.kind === "new" && start.firstMessage !== undefined,
    };
  };

  const customLaunch = async (
    session: WorkspaceSession,
    cwd: string,
  ): Promise<Launch | undefined> => {
    const saved = session.agent === undefined ? undefined : await agents.get(session.agent);
    if (saved === undefined) {
      throw new BridgeFailure("not-found", "That agent is no longer saved. Start another one.");
    }
    if (session.resumed) await refuseOpenResume(session, cwd, visibleText(saved.name));
    const start = customStart(saved, session.resumed, session.firstMessage);
    if ("problem" in start) throw new BridgeFailure("refused", start.problem);
    const file = await findProgram(start.program);
    if (file === undefined) {
      throw new BridgeFailure(
        "tool-missing",
        `Satellite can't find ${visibleText(saved.name)} at ${shortWord(start.program)}. Change it in Settings, then start it again.`,
      );
    }
    const running =
      session.firstMessage === undefined
        ? undefined
        : await wordThatRunsRequest(saved.message ?? [], messageWord);
    if (running !== undefined) throw new BridgeFailure("refused", runsRequest(running));
    if (isEnded(session)) return undefined;
    session.sessionId = randomUUID();
    return { command: { file, args: [] }, args: start.args, prompted: false };
  };

  const shellLaunch = async (): Promise<Launch> => {
    const shell = await userShell();
    if (shell === undefined) {
      throw new BridgeFailure("failed", "Satellite can't find a shell to open.");
    }
    return { command: { file: shell.file, args: [] }, args: [...shell.args], prompted: false };
  };

  const workspaceLaunch = async (session: WorkspaceSession) => {
    const cwd = await folder(session.workspace);
    const profile = await profiles.profileOf(session.workspace.projectId);
    if (isEnded(session)) return undefined;
    session.cwd = cwd;
    session.claudeFolder = profile?.parts.claude ?? null;
    const overlay = profileOverlay(profile);
    const plans = {
      claude: claudeLaunch,
      codex: codexLaunch,
      grok: grokLaunch,
      custom: customLaunch,
      shell: shellLaunch,
    };
    const planned = await plans[session.program](session, cwd);
    if (planned === undefined) return undefined;
    const place = await environment(session.workspace);
    return isEnded(session) ? undefined : { ...planned, cwd, overlay, place };
  };

  const signInLaunch = async (session: SignInSession) => {
    const profile = await profiles.profile(session.profile);
    const cwd = profile.parts[session.tool];
    if (cwd === null) {
      throw new BridgeFailure(
        "refused",
        "This profile uses your setup for that tool. Sign in to it as you normally do.",
      );
    }
    const command = await resolveTool(session.tool, { lookAgain: true });
    if (command === undefined) {
      throw new BridgeFailure(
        "tool-missing",
        `Satellite can't find ${agentNames[session.tool]}. Install it, then start it again.`,
      );
    }
    if (isEnded(session)) return undefined;
    session.cwd = cwd;
    return {
      command,
      args: [...logins[session.tool]],
      prompted: false,
      cwd,
      overlay: profileOverlay(profile),
      place: emptyOverlay,
    };
  };

  const telling = new Set<string>();
  const commandInCopy = async (request: CloudRequest): Promise<SessionOpen["command"]> => {
    if (request.program !== "custom") return null;
    const saved = await agents.get(request.agent);
    if (saved === undefined) return null;
    const start = customStart(saved, false, request.firstMessage);
    if ("problem" in start) throw new BridgeFailure("refused", start.problem);
    const running =
      request.firstMessage === undefined
        ? undefined
        : await wordThatRunsRequest(saved.message ?? [], messageWord);
    if (running !== undefined) throw new BridgeFailure("refused", runsRequest(running));
    return [nameInCopy(start.program), ...start.args];
  };

  const openBase = async (session: BaseSession): Promise<string[]> => {
    const { args, close } = await cloud.openBase(() => isEnded(session));
    void Promise.race([session.finished.promise, session.waitOver.promise]).then(close);
    return args;
  };

  const openCopy = async ({ copy, request }: CloudSession): Promise<string[]> =>
    cloud.open(copy, cloudCall(request, await commandInCopy(request)));

  const cloudLaunch = async (session: CloudSession | BaseSession) => {
    const [command, args] = await Promise.all([
      resolveTool("vercel"),
      session.program === "cloud-base" ? openBase(session) : openCopy(session),
    ]);
    if (command === undefined) {
      throw new BridgeFailure("refused", "Satellite can't find Vercel's command.");
    }
    if (isEnded(session)) return undefined;
    session.cwd = home;
    return {
      command,
      args,
      prompted: false,
      cwd: home,
      overlay: emptyOverlay,
      place: emptyOverlay,
    };
  };

  const plan = (session: Session) => {
    if (session.program === "sign-in") return signInLaunch(session);
    return isInWorkspace(session) ? workspaceLaunch(session) : cloudLaunch(session);
  };

  const launch = async (session: Session, size: { cols: number; rows: number }) => {
    const planned = await plan(session);
    if (planned === undefined) return;
    const { command, args, prompted, cwd, overlay, place } = planned;
    const failure = startFailures[session.program];
    const env = applyOverlay(
      applyOverlay(
        isInCloud(session) || session.program === "cloud-base"
          ? toolEnvironment("vercel", await childEnvironment())
          : claudeEnvironment(await childEnvironment()),
        overlay,
      ),
      place,
    );
    if (isEnded(session)) return;
    if (
      isInWorkspace(session) &&
      session.resumed &&
      session.program !== "claude" &&
      openBeside(session).length > 0
    ) {
      throw new BridgeFailure(
        "refused",
        "Another session of this agent opened in this workspace. Close it, then resume.",
      );
    }
    let pty: Terminal;
    try {
      pty = terminals.start({
        command: { file: command.file, args: [...command.args] },
        args,
        cwd,
        env,
        ...size,
      });
    } catch (error) {
      console.error("The terminal process could not start", error);
      throw new BridgeFailure("failed", failure);
    }
    session.prompted = prompted;
    session.pty = pty;
    session.startedAt = performance.now();
    running.add(session);
    const readReports = readsReports(session.program) ? createReportReader() : undefined;
    let answers = answersSupport(session.program);
    pty.onData((data) => {
      if (session.ended) return;
      const read = readReports?.(data);
      if (answers && read?.asked === true) {
        answers = false;
        pty.write(supportReply);
      }
      session.report = read?.status ?? session.report;
      showReport(session);
      if (session.program === "claude") heardOutput(session);
      session.owner.emit("terminal.data", { id: session.id, data });
    });
    pty.onExit((exitCode, signal) => {
      void exited(session, exitCode, signal);
    });
    pty.onLost(() => {
      lost(session);
    });
    const started = await Promise.race([
      pty.started,
      delay(startWaitMs, undefined, { ref: false }),
    ]);
    if (started === undefined) {
      void pty.started.then((late) => (late ? undefined : exited(session, 1, undefined)));
    } else if (!started) {
      running.delete(session);
      session.pty = undefined;
      if (session.endedBySatellite) return;
      console.error(`${programNames[session.program]} could not start`);
      throw new BridgeFailure("failed", failure);
    }
  };

  const atLimit = () =>
    new BridgeFailure(
      "limit",
      `Satellite already runs ${String(bridgeLimits.terminals)} terminals. Close one first.`,
    );

  const refuseWithoutRoom = (owner: BridgeOwner) => {
    if (closed) throw new BridgeFailure("failed", "Satellite is quitting.");
    if (goneOwners.has(owner)) throw new BridgeFailure("failed", "That window is gone.");
    if (unsettled.size >= bridgeLimits.terminals) throw atLimit();
  };

  const signingIn = (request: StartRequest) =>
    [...sessions.values()].some((other) =>
      request.program === "cloud-base"
        ? other.program === "cloud-base"
        : request.program === "cloud-github"
          ? other.program === "cloud-github" && other.copy === request.copy
          : request.program === "sign-in" &&
            other.program === "sign-in" &&
            other.profile === request.profile &&
            other.tool === request.tool,
    );

  const start = async (request: StartRequest, owner: BridgeOwner) => {
    const { id, cols, rows } = request;
    const { resume, firstMessage } =
      "resume" in request ? request : { resume: false, firstMessage: undefined };
    if (resume && firstMessage !== undefined) {
      throw new BridgeFailure("invalid-request", "A resumed session takes no first message.");
    }
    if (sessions.has(id)) {
      throw new BridgeFailure("invalid-request", "That terminal is already running.");
    }
    if (sessions.size >= 2 * bridgeLimits.terminals) throw atLimit();
    if (signingIn(request)) {
      throw new BridgeFailure(
        "refused",
        request.program === "cloud-base"
          ? "The base sandbox is already open."
          : "A sign-in for that is already open.",
      );
    }
    const core: SessionCore = {
      id,
      agent: request.program === "custom" ? request.agent : undefined,
      owner,
      resumed: resume,
      firstMessage,
      finished: Promise.withResolvers(),
      waitOver: Promise.withResolvers(),
      waitedOut: false,
      lost: false,
      state: { status: "idle", askers: [] },
      shown: "idle",
      shownFailure: null,
      shownHooksOff: false,
      shownReported: false,
      hooked: false,
      hooksOff: false,
      reported: false,
      typed: false,
      startedAt: 0,
      outputAt: 0,
      writesFreeAt: 0,
      writeWaiting: false,
      ended: false,
      endedBySatellite: false,
      closedByPage: false,
    };
    const session: Session =
      request.program === "sign-in"
        ? { ...core, program: "sign-in", profile: request.profile, tool: request.tool }
        : request.program === "cloud-base"
          ? { ...core, program: "cloud-base" }
          : request.program === "cloud-github"
            ? { ...core, program: "cloud-github", copy: request.copy, request }
            : cloud.isCopy(request.workspace.projectId)
              ? { ...core, program: "cloud-session", copy: request.workspace.projectId, request }
              : { ...core, program: request.program, workspace: request.workspace };
    sessions.set(id, session);
    watch(owner);
    try {
      if (unsettled.size >= bridgeLimits.terminals) {
        await settled([...unsettled].filter(isEnded));
        freeGone();
      }
      refuseWithoutRoom(owner);
    } catch (error) {
      end(id, session);
      throw error;
    }
    if (isEnded(session)) {
      return { windowsPty: windowsPty(), driven: drivenByVerify() };
    }
    unsettled.add(session);
    try {
      await launch(session, { cols, rows });
    } catch (error) {
      end(id, session);
      await release(session);
      settle(session);
      throw error;
    }
    if (session.pty === undefined) {
      await release(session);
      settle(session);
      tellExit(session, 0, "ended");
    }
    return { windowsPty: windowsPty(), driven: drivenByVerify() };
  };

  return {
    handlers: {
      "sessions.resumable": async ({ workspace }) => {
        try {
          await folder(workspace);
        } catch {
          return { resumable: false, unconfirmed: null };
        }
        const recorded = await last.get(workspace);
        if (recorded === undefined) return { resumable: false, unconfirmed: null };
        await untilEnded(recorded);
        const same = (await last.get(workspace)) === recorded;
        const left = unconfirmed(recorded, await last.held(recorded));
        if (!same || left.length === 0) {
          return { resumable: same && !holds(recorded), unconfirmed: null };
        }
        return { resumable: false, unconfirmed: left.includes(0) ? "restart" : "check" };
      },
      "terminal.start": start,
      "terminal.write": async ({ id, data }, owner) => {
        const session = held(id, owner);
        await paced(session, data.length);
        if (session.pty === undefined || session.ended) return {};
        if (session.program === "claude") heardKeys(session, data);
        if (session.program === "cloud-session" && session.request.program === "claude") {
          const name = keyHeard(cloud.status(session.copy, id), data);
          if (name !== undefined && !telling.has(id)) {
            telling.add(id);
            void cloud.heard(session.copy, id, name).finally(() => telling.delete(id));
          }
        }
        session.pty.write(data);
        return {};
      },
      "terminal.resize": ({ id, cols, rows }, owner) =>
        answered(() => {
          held(id, owner).pty?.resize(cols, rows);
        }),
      "terminal.close": ({ id }, owner) =>
        answered(() => {
          const session = held(id, owner);
          session.closedByPage = true;
          end(id, session);
        }),
      "terminal.ack": ({ id, chars }, owner) =>
        answered(() => {
          held(id, owner).pty?.ack(chars);
        }),
    },
    sessionsInside: {
      countInside: (folder) => inside(folder).length,
      async lostInside(folder) {
        const saved = await last.held();
        freeGone();
        const held = stillHeld(saved.filter((hold) => isInsidePath(folder, hold.folder)));
        return held.length > 0 || inside(folder).some(({ waitedOut }) => waitedOut);
      },
      async stopInside(folder) {
        const stopping = inside(folder);
        await stop(stopping);
        const left = alive();
        return !stopping.some((session) => left.has(session));
      },
    },
    async stopProject(projectId) {
      const stopping = [...alive()].filter(
        (session) => isInWorkspace(session) && session.workspace.projectId === projectId,
      );
      await stop(stopping);
      for (const place of recordedPrompt.keys()) {
        if (place.startsWith(`${projectId}/`)) recordedPrompt.delete(place);
      }
      return !stopping.some((session) => running.has(session));
    },
    dismiss(id, owner) {
      const session = held(id, owner);
      if (session.ended || !needsYou(session.state.status)) return;
      session.dismissed = true;
      tellNeeding();
    },
    hookEvent(launchId, event, sessionId) {
      const session = launches.get(launchId);
      if (session === undefined || session.ended) return;
      session.hooked = true;
      session.hooksOff = false;
      session.submittedAt = undefined;
      if (session.quietTimer !== undefined) {
        if (event.name === "PostToolUse" || event.name === "PostToolUseFailure") {
          awaitQuiet(session);
        } else if (event.name !== "SubagentStart" && event.name !== "SubagentStop") {
          clearTimeout(session.quietTimer);
          session.quietTimer = undefined;
          if (event.name === "Stop") followWork(session, { name: "Interrupted" });
        }
      }
      if (sessionId !== null) session.sessionId = sessionId;
      if (event.name === "UserPromptSubmit" && session.sessionId !== undefined) {
        const { workspace, sessionId: submitted, claudeFolder } = session;
        const place = placeOf(workspace);
        const prompt = ++promptCount;
        void profiles
          .profileOf(workspace.projectId)
          .then((profile) => {
            const now = profile?.parts.claude ?? null;
            if (now !== claudeFolder || prompt <= (recordedPrompt.get(place) ?? 0)) return;
            recordedPrompt.set(place, prompt);
            return last.set(workspace, submitted);
          })
          .catch(() => undefined);
      }
      move(session, event);
      if (event.name === "Interrupt" && session.state.status === "working") awaitQuiet(session);
    },
    roots() {
      return [...running].flatMap((session) => {
        if (!isInWorkspace(session)) return [];
        const { ended, owner, id, program, workspace, pty } = session;
        if (ended || pty === undefined || pty.before === null) return [];
        const shell = program === "shell";
        return [
          { owner, root: { session: id, workspace, pid: pty.pid, spawnedAt: pty.before, shell } },
        ];
      });
    },
    closeState(id, owner) {
      const session = sessions.get(id);
      if (session?.owner !== owner || session.ended) return undefined;
      if (session.pty === undefined) return { midTask: false, unseen: true };
      if (!running.has(session)) return undefined;
      return { midTask: isMidTask(session), unseen: isUnseen(session) };
    },
    quitStates() {
      freeGone();
      const counted = [...running].filter(isInWorkspace);
      const live = counted.filter(({ ended }) => !ended);
      const lost = counted.filter((session) => session.lost).length;
      const starting = [...sessions.values()].filter(
        (session) => isInWorkspace(session) && !session.ended && session.pty === undefined,
      ).length;
      return {
        sessions: live.length + lost + starting,
        lost,
        midTask: live.filter(isMidTask).length,
        unseen: live.filter(isUnseen).length + starting,
      };
    },
    async closeAll() {
      closed = true;
      for (const [id, session] of sessions) end(id, session);
      await settled([...unsettled]);
      freeGone();
      await Promise.all(
        [...running].flatMap((session) => {
          const hold = session.hold ?? holdOf(session);
          return hold === undefined ? [] : [last.hold(hold)];
        }),
      );
      terminals.end();
      await stopListenerOnceIdle();
    },
  };
}
