import { z } from "zod";
import {
  cloudNetwork,
  copyVariables,
  isSeenNetwork,
  setupChars,
  setupCommand,
  variablesStamp,
} from "./cloud-choices.ts";
import { extensionId, extensionLimits, viewIdPattern } from "./extensions/manifest.ts";
import { githubRepository, releaseTag } from "./extensions/official.ts";
import { glyphSeedLimit, projectHues } from "./project-glyph.ts";
import { profileLimits, profileTools } from "./profiles.ts";
import { curatedThemeIds } from "./themes/curated-themes.ts";
import { isStartRef, workspaceNameLimit, workspaceNameProblem } from "./workspace-name.ts";

export type BridgeChannel = keyof typeof bridgeRequests;
export type BridgeRequest<C extends BridgeChannel> = z.output<
  (typeof bridgeRequests)[C]["request"]
>;
export type BridgeResponse<C extends BridgeChannel> = z.output<
  (typeof bridgeRequests)[C]["response"]
>;
export type BridgeEventName = keyof typeof bridgeEvents;
export type BridgeEventPayload<E extends BridgeEventName> = z.output<(typeof bridgeEvents)[E]>;
export type BridgeErrorCode = z.output<typeof bridgeErrorCode>;
export type ThemeChoice = z.output<typeof themeChoice>;
export type TitleBarFrame = z.output<typeof titleBarFrame>;
export type WindowFrame = z.output<typeof windowFrame>;
export type ZoomStep = z.output<typeof zoomStep>;
export type UpdateState = z.output<typeof updateState>;
export type UpdateFailure = z.output<typeof updateFailure>;
export type SessionStatus = z.output<typeof sessionStatus>;
export type SessionEnding = z.output<typeof sessionEnding>;
export type TurnFailure = z.output<typeof turnFailure>;
export type WorkspaceKey = z.output<typeof workspaceKey>;
export type WorkspaceRef = z.output<typeof workspaceRef>;
export type InterfaceState = z.output<typeof interfaceState>;
export type WorkspaceView = z.output<typeof workspaceView>;
export type ProjectView = z.output<typeof projectView>;
export type StartView = z.output<typeof startView>;
export type StartChoice = z.output<typeof startChoice>;
export type CreationStep = z.output<typeof creationStep>;
export type LossView = z.output<typeof lossView>;
export type ToolState = z.output<typeof toolState>;
export type GhState = z.output<typeof ghState>;
export type AgentId = z.output<typeof agentId>;
export type CustomAgentId = z.output<typeof customAgentId>;
export type AgentKey = z.output<typeof agentKey>;
export type CustomAgent = z.output<typeof customAgent>;
export type AgentState = z.output<typeof agentState>;
export type ToolCheck = z.output<typeof toolCheck>;
export type GhTokenVariable = z.output<typeof ghTokenVariable>;
export type InstallFix = z.output<typeof installFix>;
export type ChangeLetter = z.output<typeof changeLetter>;
export type ChangesView = z.output<typeof changesView>;
export type ChangedFile = z.output<typeof changedFile>;
export type ChangesList = BridgeResponse<"changes.list">;
export type FilesList = BridgeResponse<"files.list">;
export type FolderListing = z.output<typeof folderListing>;
export type FileEntry = z.output<typeof fileEntry>;
export type FileRead = BridgeResponse<"files.read">;
export type FilesFind = BridgeResponse<"files.find">;
export type FileTabs = z.output<typeof fileTabs>;
export type ImageType = z.output<typeof imageType>;
export type FileSides = BridgeResponse<"changes.file">;
export type ProjectLook = z.output<typeof projectLook>;
export type StoredProfileView = z.output<typeof storedProfileView>;
export type ProfileView = z.output<typeof profileView>;
export type AccountStatus = z.output<typeof accountStatus>;
export type UsageLimit = z.output<typeof usageLimit>;
export type UsageLimits = z.output<typeof usageLimits>;
export type ExtensionView = z.output<typeof extensionView>;
export type BridgeResult<T> =
  { ok: true; value: T } | { ok: false; error: { code: BridgeErrorCode; message: string } };

export const linkRefusal =
  "Satellite opens only plain web addresses, http or https with a real host and no sign-in or hidden characters.";
export const bridgeLimits = {
  terminalWriteChars: 65536,
  terminalOutputChars: 65536,
  terminals: 16,
  workspacesPerProject: 20,
  outsideWorktreesPerProject: 30,
  workspacesNeeding: 4200,
  messageChars: 1000,
  linkChars: 2048,
  firstMessageChars: 8000,
  customAgents: 20,
  agentNameChars: 40,
  agentCommandChars: 1000,
  cols: { min: 2, max: 500 },
  rows: { min: 1, max: 300 },
};

const projectsLimit = 200;
const watchedProjects = z.array(z.uuid()).max(projectsLimit);

export const changesLimits = {
  files: 1000,
  parsed: 5000,
  sideBytes: 1_048_576,
  sideLines: 20_000,
  countedFiles: 200,
  countedBytes: 8_388_608,
  binaryProbe: 8000,
  pathChars: 4096,
  linkChars: 4096,
  stampChars: 200,
  conflictNames: 5,
  commits: 50,
  subjectChars: 200,
};

export const filesLimits = {
  folders: 16,
  folderScan: 5000,
  folderEntries: 1000,
  nameChars: 255,
  imageBytes: 5_242_880,
  imagePixels: 50_000_000,
  imageBase64Chars: 6_990_508,
  findNames: 200_000,
  findResults: 50,
  queryChars: 200,
  tabsPerWorkspace: 12,
  tabbedWorkspaces: 50,
  tabPathChars: 1024,
};

export const looksLimits = {
  chosenBytes: 20 * 1024 * 1024,
  chosenPixels: 25_000_000,
  iconSide: 128,
  iconBytes: 262_144,
  iconBase64Chars: 349_528,
};

export const interfaceLimits = {
  sidebar: { min: 200, max: 360, initial: 252 },
  rail: { min: 300, max: 440, initial: 348 },
  centreMin: 400,
};

export const themeChoice = z.enum(["system", "light", "dark", ...curatedThemeIds]);
const titleBarFrame = z.enum(["inset", "overlay", "native"]);
const windowFrame = z.strictObject({
  frame: titleBarFrame,
  fullScreen: z.boolean(),
  zoom: z.number().positive(),
});
const zoomStep = z.enum(["in", "out", "actual"]);
export const sessionStatus = z.enum(["idle", "working", "needs-you", "done", "stopped"]);
const sessionEnding = z.enum(["ended", "unexpected", "resume-failed"]);
export const turnFailure = z.enum(["limit", "sign-in", "account", "server", "error"]);
export const workspaceKey = z.union([z.literal("main"), z.uuid()]);
export const changeLetter = z.enum(["A", "M", "D", "R", "C", "T", "U"]);
const workspaceRef = z.strictObject({ projectId: z.uuid(), workspace: workspaceKey });
export const workspaceName = z
  .string()
  .min(1)
  .max(workspaceNameLimit)
  .refine((name) => workspaceNameProblem(name) === null);
const refName = z.string().min(6).max(300).refine(isStartRef);
const count = z.int().min(0).max(1_000_000);
const changesView = z.enum(["branch", "uncommitted"]);
const changePath = z.string().min(1).max(changesLimits.pathChars);
const shortOid = z.string().regex(/^[0-9a-f]{7}$/);
const fullOid = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/);
const sideText = z.string().max(changesLimits.sideBytes);
const changedFile = z.strictObject({
  path: changePath,
  from: changePath.nullable(),
  letter: changeLetter,
  tracked: z.boolean(),
  kind: z.enum(["text", "binary", "submodule", "repository"]),
  added: count.nullable(),
  removed: count.nullable(),
  stamp: z.string().min(1).max(changesLimits.stampChars),
  stamped: z.boolean(),
});
const filePath = z.string().min(1).max(changesLimits.pathChars);
const folderPath = z.string().max(changesLimits.pathChars);
const fileStamp = z.string().min(1).max(changesLimits.stampChars);
const fileEntry = z.strictObject({
  name: z.string().min(1).max(filesLimits.nameChars),
  kind: z.enum(["file", "folder", "repository", "link"]),
  ignored: z.boolean(),
});
const folderListing = z.discriminatedUnion("state", [
  z.strictObject({
    state: z.literal("listed"),
    entries: z.array(fileEntry).max(filesLimits.folderEntries),
    more: count,
  }),
  z.strictObject({ state: z.enum(["missing", "unreadable", "too-many", "hung", "failed"]) }),
]);
const imageType = z.enum(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const fileTabs = z
  .strictObject({
    projectId: z.uuid(),
    workspace: workspaceKey,
    paths: z.array(filePath).min(1).max(filesLimits.tabsPerWorkspace),
    active: z
      .int()
      .min(0)
      .max(filesLimits.tabsPerWorkspace - 1),
  })
  .refine(({ paths, active }) => active < paths.length && new Set(paths).size === paths.length);
export const updateVersion = z
  .string()
  .max(32)
  .regex(/^\d{1,5}\.\d{1,5}\.\d{1,5}(?:-[0-9A-Za-z.]{1,12})?$/);
const updateFailure = z.enum(["offline", "checksum", "read-only", "other"]);
export const updateState = z.discriminatedUnion("phase", [
  z.strictObject({ phase: z.literal("unavailable") }),
  z.strictObject({ phase: z.literal("unchecked") }),
  z.strictObject({ phase: z.literal("checking") }),
  z.strictObject({ phase: z.literal("current") }),
  z.strictObject({ phase: z.literal("downloading"), version: updateVersion }),
  z.strictObject({ phase: z.literal("ready"), version: updateVersion }),
  z.strictObject({ phase: z.literal("failed"), failure: updateFailure }),
]);
export const agentId = z.enum(["claude", "codex", "grok"]);
export const customAgentId = z.templateLiteral(["custom:", z.uuid()]);
export const agentKey = z.union([agentId, customAgentId]);
export const railTab = z.strictObject({
  extensionId,
  viewId: z.string().regex(viewIdPattern),
});
export const interfaceState = z.strictObject({
  selected: workspaceRef.nullable(),
  columns: z.strictObject({
    sidebar: z.int().min(interfaceLimits.sidebar.min).max(interfaceLimits.sidebar.max),
    rail: z.int().min(interfaceLimits.rail.min).max(interfaceLimits.rail.max),
  }),
  sidebar: z.enum(["shown", "hidden"]),
  rail: z.enum(["shown", "hidden"]),
  theme: themeChoice,
  notifications: z.boolean(),
  answerCards: z.boolean(),
  updates: z.boolean(),
  guideSeen: z.boolean(),
  seenVersion: updateVersion.nullable(),
  agent: agentKey,
  railTab: railTab.nullable(),
  pinned: z
    .array(z.uuid())
    .max(projectsLimit)
    .refine((ids) => new Set(ids).size === ids.length),
  files: z
    .array(fileTabs)
    .max(filesLimits.tabbedWorkspaces)
    .refine(
      (tabs) =>
        new Set(tabs.map(({ projectId, workspace }) => `${projectId}/${workspace}`)).size ===
        tabs.length,
    ),
});
export const workspaceView = z.strictObject({
  key: workspaceKey,
  name: workspaceName.nullable(),
  branch: z.string().min(1).max(255).nullable(),
  ahead: count.nullable(),
  behind: count.nullable(),
  changed: count.nullable(),
  outside: z.boolean(),
  inside: workspaceKey.nullable(),
  folder: z.string().max(4096),
  unread: z.literal(true).optional(),
});
const projectView = z.strictObject({
  id: z.uuid(),
  name: z.string().min(1).max(255),
  parent: z.string().max(255),
  folder: z.string().min(1).max(4096),
  missing: z.enum(["folder", "repository"]).nullable(),
  worktrees: z.string().min(1).max(300).optional(),
  workspaces: z
    .array(workspaceView)
    .min(1)
    .max(bridgeLimits.workspacesPerProject + bridgeLimits.outsideWorktreesPerProject + 1),
});
const startView = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("remote"),
    remote: z.string().min(1).max(100),
    branch: z.string().min(1).max(255).nullable(),
  }),
  z.strictObject({ kind: z.literal("local"), branch: z.string().min(1).max(255).nullable() }),
  z.strictObject({ kind: z.literal("empty") }),
]);
const startChoice = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("default") }),
  z.strictObject({ kind: z.literal("ref"), ref: refName }),
]);
const creationStep = z.enum(["start", "branch", "worktree", "files", "save"]);
const subjects = z.array(z.string().max(200)).max(5);
const lossView = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("unpushed"), count, subjects }),
  z.strictObject({ kind: z.literal("lost"), count, subjects }),
  z.strictObject({ kind: z.literal("no-remote") }),
  z.strictObject({ kind: z.literal("unknown") }),
]);
const loginText = "[A-Za-z0-9_-]{1,39}";
export const ghLogin = new RegExp(`^${loginText}$`);
export const ghNoreply = new RegExp(`^\\d+\\+${loginText}@users\\.noreply\\.github\\.com$`);
export const ghHost =
  /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*(?::\d{1,5})?$/;
export const ghTokenVariable = z.enum([
  "GH_TOKEN",
  "GITHUB_TOKEN",
  "GH_ENTERPRISE_TOKEN",
  "GITHUB_ENTERPRISE_TOKEN",
]);
const toolReady = z.strictObject({
  state: z.literal("ready"),
  version: z.string().min(1).max(200),
});
const windowsPty = z.strictObject({
  backend: z.literal("conpty"),
  buildNumber: z.number().int().positive(),
});
export type WindowsPty = z.output<typeof windowsPty>;
export const processesLimits = { rows: 200, ports: 4, commandChars: 200, more: 100_000 };
export const pullRequestLimits = {
  nameChars: 255,
  urlChars: 2048,
  checks: 100,
  reviewers: 20,
  threads: 100,
  logLines: 40,
  logLineChars: 400,
} as const;
const pullRequestAddress = z
  .string()
  .max(pullRequestLimits.urlChars)
  .regex(/^https:\/\//);
const shortName = z.string().max(pullRequestLimits.nameChars);
const digits = z.string().regex(/^[0-9]{1,20}$/);
const checkResult = z.enum(["failed", "pending", "passed", "skipped", "cancelled", "unknown"]);
const pullRequestNeed = z.enum(["checks", "review", "conflicts"]);
const pullRequestTrouble = z.enum([
  "signed-out",
  "gh-missing",
  "gh-old",
  "offline",
  "other-host",
  "rate-limited",
  "hung",
  "failed",
]);
const pullRequestCheck = z.strictObject({
  name: shortName,
  workflow: shortName.nullable(),
  result: checkResult,
  url: pullRequestAddress.nullable(),
  job: digits.nullable(),
});
const pullRequestReviewer = z.strictObject({
  login: shortName.nullable(),
  state: z.enum(["approved", "changes-requested"]),
  onHead: z.boolean(),
});
const pullRequestDetail = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("read"), openThreads: count, moreThreads: count }),
  z.strictObject({ kind: z.literal("unavailable"), reason: pullRequestTrouble }),
]);
export const pullRequestAnswer = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("found"),
    number: z.int().min(1).max(9_999_999_999),
    url: pullRequestAddress,
    host: z.string().regex(ghHost),
    state: z.enum(["open", "draft", "merged", "closed"]),
    base: shortName.nullable(),
    head: shortName.nullable(),
    crossRepository: z.boolean(),
    mergeable: z.enum(["mergeable", "conflicting", "unknown"]),
    mergeState: z.enum([
      "behind",
      "blocked",
      "clean",
      "dirty",
      "draft",
      "has-hooks",
      "unstable",
      "unknown",
    ]),
    review: z.enum(["approved", "changes-requested", "review-required", "none"]),
    reviewers: z.array(pullRequestReviewer).max(pullRequestLimits.reviewers),
    counts: z.strictObject({ failed: count, pending: count, passed: count, total: count }),
    needs: z.array(pullRequestNeed).max(3),
    headOid: fullOid.nullable(),
    checks: z.array(pullRequestCheck).max(pullRequestLimits.checks),
    detail: pullRequestDetail.nullable(),
    branch: z.string().min(1).max(255).nullable(),
  }),
  z.strictObject({
    kind: z.literal("absent"),
    reason: z.enum(["none", "not-pushed", "target"]),
  }),
  z.strictObject({ kind: z.literal("unavailable"), reason: pullRequestTrouble }),
]);
export type CheckResult = z.output<typeof checkResult>;
export type PullRequestNeed = z.output<typeof pullRequestNeed>;
export type PullRequestTrouble = z.output<typeof pullRequestTrouble>;
export type PullRequestCheck = z.output<typeof pullRequestCheck>;
export type PullRequestDetail = z.output<typeof pullRequestDetail>;
export type PullRequestReviewer = z.output<typeof pullRequestReviewer>;
export type PullRequestAnswer = z.output<typeof pullRequestAnswer>;
export type PullRequestFound = Extract<PullRequestAnswer, { kind: "found" }>;
const installFix = z.strictObject({
  kind: z.enum(["command", "address"]),
  text: z.string().min(1).max(200),
});
const toolMissing = z.strictObject({ state: z.literal("missing"), fix: installFix });
const toolBroken = z.strictObject({ state: z.literal("broken") });
const toolState = z.discriminatedUnion("state", [toolReady, toolMissing, toolBroken]);
const ghState = z.discriminatedUnion("state", [
  toolReady.extend({
    account: z.string().regex(ghLogin).nullable(),
    host: z.string().regex(ghHost).nullable(),
  }),
  toolMissing,
  toolBroken,
  z.strictObject({ state: z.literal("signed-out"), reason: z.enum(["none", "failed"]) }),
  z.strictObject({ state: z.literal("token-refused"), variable: ghTokenVariable }),
]);
const agentState = z.discriminatedUnion("state", [
  toolReady,
  toolMissing,
  toolBroken,
  toolReady.extend({ state: z.literal("too-old"), minimum: z.string().min(1).max(20) }),
]);
const toolCheck = z.strictObject({
  git: toolState,
  gh: ghState,
  claude: agentState,
});
const cloudName = z.string().min(1).max(100);
export const cloudTeamId = z.string().regex(/^team_[A-Za-z0-9]{1,64}$/);
export const cloudPeople = z.string().regex(/^[0-9a-f]{64}$/);
export const cloudLimits = { teams: 100, named: 6 };
const cloudTeam = z.strictObject({
  id: cloudTeamId,
  name: cloudName,
  plan: z.enum(["hobby", "pro", "enterprise"]).nullable(),
  others: z.array(cloudName).max(cloudLimits.named),
  more: z.int().nonnegative(),
  people: cloudPeople.nullable(),
  trusted: z.boolean(),
});
const cloudProblem = z.string().min(1).max(300);
const cloudAccount = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("reading") }),
  toolMissing,
  toolBroken,
  toolReady.extend({
    state: z.literal("too-old"),
    minimum: z.string().min(1).max(20),
    fix: installFix,
  }),
  z.strictObject({ state: z.literal("signed-out"), problem: cloudProblem.nullable() }),
  z.strictObject({ state: z.literal("signing-in"), code: z.string().max(20).nullable() }),
  z.strictObject({ state: z.literal("unread"), problem: cloudProblem }),
  z.strictObject({
    state: z.literal("connected"),
    account: cloudName,
    teams: z.array(z.strictObject({ id: cloudTeamId, name: cloudName })).max(cloudLimits.teams),
    team: cloudTeam.nullable(),
    problem: cloudProblem.nullable(),
  }),
]);
export const cloudRegion = z.enum([
  "iad1",
  "sfo1",
  "gru1",
  "lhr1",
  "fra1",
  "bom1",
  "sin1",
  "hnd1",
  "syd1",
]);
const cloudAgentVersion = z.string().min(1).max(40).nullable();
const cloudBase = z.discriminatedUnion("state", [
  z.strictObject({ state: z.enum(["closed", "reading", "none"]) }),
  z.strictObject({ state: z.literal("unread"), problem: cloudProblem }),
  z.strictObject({
    state: z.literal("ready"),
    region: z.string().min(1).max(8),
    agents: z.strictObject({
      claude: cloudAgentVersion,
      codex: cloudAgentVersion,
      grok: cloudAgentVersion,
    }),
  }),
]);
const cloudWeb = z.discriminatedUnion("state", [
  z.strictObject({ state: z.enum(["closed", "reading", "none"]) }),
  z.strictObject({ state: z.literal("unread"), problem: cloudProblem }),
  z.strictObject({
    state: z.literal("ready"),
    address: z.url({ protocol: /^https$/ }).max(300),
    current: z.boolean(),
    guarded: z.boolean(),
  }),
]);
const cloudJob = z.union([agentId, z.enum(["base", "web", "terminal"])]);
export const cloudSize = z.union([z.literal(2), z.literal(4), z.literal(8)]);
export const cloudQuiet = z.enum(["15m", "30m", "2h"]);

export function tunesSomething({
  quiet,
  keep,
  network,
}: Partial<Record<"quiet" | "keep" | "network", unknown>>): boolean {
  return [quiet, keep, network].some((one) => one !== undefined);
}

export const cloudStep = z.enum(["start", "github", "clone", "setup", "ready", "failed"]);
export const sessionProgram = z.enum(["claude", "codex", "grok", "custom", "shell", "github"]);
export const copySession = z.strictObject({
  id: z.uuid(),
  program: sessionProgram,
  agent: agentKey.nullable(),
  workspace: workspaceKey,
  title: z.string().max(200),
  state: z.enum(["running", "asleep", "ended"]),
  status: sessionStatus,
  failure: turnFailure.nullable(),
  reported: z.boolean(),
  since: z.int().nonnegative(),
  activeAt: z.int().nonnegative(),
  createdAt: z.int().nonnegative(),
  places: z
    .array(
      z.strictObject({
        workspace: workspaceKey,
        active: z.boolean(),
        at: z.int().nonnegative(),
        file: z.string().max(4096).nullable(),
      }),
    )
    .max(64),
});
export const copyWorkspaces = z
  .array(workspaceView)
  .max(bridgeLimits.workspacesPerProject + bridgeLimits.outsideWorktreesPerProject + 1);
export const copySessionsLimit = 40;
const cloudCopy = z.strictObject({
  id: z.uuid(),
  repository: githubRepository.nullable(),
  agent: agentKey,
  size: z.int().min(1).max(64),
  quiet: cloudQuiet,
  state: z.enum(["making", "on", "waking", "stopping", "asleep", "failed", "removing"]),
  madeAt: z.int().nonnegative().nullable(),
  working: z.boolean(),
  unpushed: z.string().max(200),
  step: cloudStep.nullable(),
  since: z.int().nonnegative(),
  sleepsAt: z.int().nonnegative().nullable(),
  stopsAt: z.int().nonnegative().nullable(),
  keep: z.boolean(),
  network: cloudNetwork,
  confined: z.boolean(),
  deletedAt: z.int().nonnegative().nullable(),
  setup: z
    .strictObject({
      command: z.string().max(setupChars),
      state: z.enum(["none", "running", "done", "failed"]),
    })
    .nullable(),
  variables: copyVariables.nullable(),
  github: z.strictObject({ account: z.string().regex(ghLogin).nullable() }).nullable(),
  problem: cloudProblem.nullable(),
  workspaces: copyWorkspaces,
  agents: z.array(agentId).max(agentId.options.length),
  sessions: z.array(copySession).max(copySessionsLimit),
});
const cloudCopies = z.strictObject({
  read: z.boolean(),
  problem: cloudProblem.nullable(),
  list: z.array(cloudCopy).max(1000),
});
const cloudView = z.strictObject({
  account: cloudAccount,
  base: cloudBase,
  web: cloudWeb,
  copies: cloudCopies,
  working: cloudJob.nullable(),
  problem: z.strictObject({ job: cloudJob, text: cloudProblem }).nullable(),
});
export const cloudAct = z.enum(["stop", "restart", "resize", "wake", "remove", "retry"]);
export type CloudSize = z.output<typeof cloudSize>;
export type CloudAct = z.output<typeof cloudAct>;
export type CloudCopyView = z.output<typeof cloudCopy>;
export type CloudJob = z.output<typeof cloudJob>;
export type CloudWeb = z.output<typeof cloudWeb>;
export type CloudBase = z.output<typeof cloudBase>;
export type CloudRegion = z.output<typeof cloudRegion>;
export type CloudTeam = z.output<typeof cloudTeam>;
export type CloudAccount = z.output<typeof cloudAccount>;
export type CloudView = z.output<typeof cloudView>;
export const defaultInterfaceState: InterfaceState = {
  selected: null,
  columns: { sidebar: interfaceLimits.sidebar.initial, rail: interfaceLimits.rail.initial },
  sidebar: "shown",
  rail: "shown",
  theme: "system",
  notifications: true,
  answerCards: true,
  updates: true,
  guideSeen: false,
  seenVersion: null,
  agent: "claude",
  railTab: null,
  pinned: [],
  files: [],
};

const terminalId = z.uuid();
export const firstMessage = z
  .string()
  .max(bridgeLimits.firstMessageChars)
  .regex(/\S\s+\S/)
  .refine((text) => !text.includes("\0"));
const cols = z.int().min(bridgeLimits.cols.min).max(bridgeLimits.cols.max);
const rows = z.int().min(bridgeLimits.rows.min).max(bridgeLimits.rows.max);
const empty = z.strictObject({});
const copyRun = z.strictObject({ madeAt: z.int().nonnegative(), since: z.int().nonnegative() });
const saveAnswer = z.strictObject({ unread: z.literal(true).optional() });
export const tuneShape = {
  copy: z.uuid(),
  quiet: cloudQuiet.optional(),
  keep: z.boolean().optional(),
  network: cloudNetwork.optional(),
  seenNetwork: cloudNetwork.optional(),
};
export const setupShape = { copy: z.uuid(), setup: setupCommand, seenSetup: setupCommand };
export const variablesShape = {
  copy: z.uuid(),
  variables: copyVariables,
  seenVariables: variablesStamp,
};
const installedExtensions = 50;
const extensionView = z.strictObject({
  id: extensionId,
  name: z.string().min(1).max(extensionLimits.idChars),
  icon: z
    .string()
    .regex(/^[A-Za-z0-9+/]*={0,2}$/)
    .max(extensionLimits.iconBase64Chars)
    .nullable(),
  version: z.string().max(extensionLimits.versionChars),
  description: z.string().max(extensionLimits.descriptionChars),
  source: z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("github"),
      repository: z.string().max(140),
      tag: z.string().max(100),
    }),
    z.strictObject({ kind: z.literal("folder"), folder: z.string().max(4096) }),
  ]),
  on: z.boolean(),
  available: z.boolean(),
  helper: z.boolean(),
  problem: z.string().max(300).nullable(),
  views: z
    .array(
      z.strictObject({
        id: z.string().max(32),
        title: z.string().max(extensionLimits.titleChars),
        in: z.enum(["rail", "tab"]),
        page: z.string().max(extensionLimits.pageChars),
      }),
    )
    .max(extensionLimits.views),
});
const extensionList = z.strictObject({
  extensions: z.array(extensionView).max(installedExtensions),
});
const storeName = z.string().min(1).max(64);
const storePlace = { id: extensionId, project: z.uuid().nullable() };
const storeText = z.string().max(1_048_576);
const shownText = z.string().max(4096);
const viewContext = z.strictObject({
  project: z.strictObject({ id: z.uuid(), name: shownText, folder: shownText }).nullable(),
  workspace: z
    .strictObject({ name: shownText, folder: shownText, branch: shownText.nullable() })
    .nullable(),
});
const processId = z.int().min(2).max(4_294_967_295);
const processStart = z.int().min(1).max(8_640_000_000_000_000);
const loopbackAddress = z
  .string()
  .regex(/^http:\/\/(?:127\.0\.0\.1|\[::1\])(?::[1-9][0-9]{0,4})?\/$/);
export const processRow = z.strictObject({
  workspace: workspaceRef,
  session: terminalId,
  pid: processId,
  started: processStart,
  command: z.string().max(processesLimits.commandChars),
  cut: z.boolean(),
  ports: z
    .array(z.strictObject({ port: z.int().min(1).max(65535), url: loopbackAddress.nullable() }))
    .max(processesLimits.ports),
});
export type ProcessRow = z.output<typeof processRow>;
const processList = z.strictObject({
  at: processStart,
  rows: z.array(processRow).max(processesLimits.rows * bridgeLimits.terminals),
  more: z
    .array(
      z.strictObject({
        workspace: workspaceRef,
        count: z.int().min(1).max(processesLimits.more),
      }),
    )
    .max(bridgeLimits.terminals),
});
const processStopped = z.strictObject({ pid: processId, started: processStart });
const fingerprint = z.string().regex(/^[0-9a-f]{64}$/);
const startBranch = z.strictObject({ ref: refName, label: z.string().min(1).max(255) });

const agentName = z.string().min(1).max(bridgeLimits.agentNameChars);
const agentCommand = z.string().min(1).max(bridgeLimits.agentCommandChars);
const customAgent = z.strictObject({
  id: customAgentId,
  name: agentName,
  start: agentCommand,
  message: agentCommand.nullable(),
  resume: agentCommand.nullable(),
});
const customAgents = z.array(customAgent).max(bridgeLimits.customAgents);
const projectLook = z.strictObject({
  projectId: z.uuid(),
  hue: z.enum(projectHues),
  seed: z.int().min(0).max(glyphSeedLimit),
  image: z
    .string()
    .regex(/^[A-Za-z0-9+/]*={0,2}$/)
    .max(looksLimits.iconBase64Chars)
    .nullable(),
});
const lookOf = z.strictObject({ projectId: z.uuid() });

const plainText = (text: string) => text.trim() !== "" && !/\p{Cc}/u.test(text);
export const profileName = z.string().min(1).max(profileLimits.nameChars).refine(plainText);
const profileFolder = z.string().min(1).max(profileLimits.folderChars);
const storedProfileView = z.strictObject({
  id: z.uuid(),
  name: profileName,
  hue: z.enum(projectHues),
  parts: z.strictObject({
    claude: profileFolder.nullable(),
    codex: profileFolder.nullable(),
  }),
});
const profileView = storedProfileView.extend({
  shown: z.strictObject({
    claude: profileFolder.nullable(),
    codex: profileFolder.nullable(),
  }),
});
const partChoice = z.enum(["same", "own"]);
const partRequest = z.strictObject({ choice: partChoice, copy: z.boolean() });
const accountStatus = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("same") }),
  z.strictObject({
    state: z.literal("signed-in"),
    account: z.string().max(300).nullable(),
    detail: z.string().max(300).nullable(),
    folder: profileFolder,
    shown: profileFolder,
  }),
  z.strictObject({
    state: z.literal("signed-out"),
    folder: profileFolder,
    shown: profileFolder,
    yourConsole: z.literal(true).optional(),
  }),
  z.strictObject({ state: z.literal("missing") }),
  z.strictObject({
    state: z.literal("unknown"),
    folder: profileFolder.nullable(),
    shown: profileFolder.nullable(),
  }),
]);
const usageLimit = z.strictObject({
  used: z.int().min(0).max(100),
  resets: z.number().positive().nullable(),
});
const usageLimits = z.strictObject({
  hours: usageLimit.nullable(),
  week: usageLimit.nullable(),
});
const environmentEntries = 40;
const movedProjects = z.array(z.uuid()).max(projectsLimit);

export const bridgeRequests = {
  "tools.check": { request: empty, response: toolCheck },
  "tools.check-codex": { request: empty, response: agentState },
  "tools.check-grok": { request: empty, response: agentState },
  "agents.list": {
    request: empty,
    response: z.strictObject({
      agents: customAgents,
      notice: z.string().max(300).nullable(),
    }),
  },
  "agents.save": {
    request: customAgent.extend({ id: customAgentId.nullable() }),
    response: z.strictObject({ agents: customAgents, saved: z.boolean() }),
  },
  "agents.remove": {
    request: z.strictObject({ id: customAgentId }),
    response: z.strictObject({ agents: customAgents }),
  },
  "profiles.list": {
    request: empty,
    response: z.strictObject({
      profiles: z.array(profileView).max(profileLimits.profiles),
      used: z
        .array(z.strictObject({ projectId: z.uuid(), profileId: z.uuid() }))
        .max(projectsLimit),
      gone: z.array(z.uuid()).max(projectsLimit),
      unsure: z.array(z.uuid()).max(projectsLimit),
      notice: z.string().max(300).nullable(),
    }),
  },
  "profiles.save": {
    request: z.strictObject({
      id: z.uuid().nullable(),
      name: profileName,
      hue: z.enum(projectHues),
      parts: z.strictObject({ claude: partRequest, codex: partRequest }),
    }),
    response: z.strictObject({
      profile: profileView,
      skipped: z.array(z.string().min(1).max(100)).max(20),
      projects: movedProjects,
    }),
  },
  "profiles.remove": {
    request: z.strictObject({ id: z.uuid() }),
    response: z.strictObject({ projects: movedProjects }),
  },
  "profiles.choose-folder": {
    request: z.strictObject({ id: z.uuid(), tool: z.enum(profileTools) }),
    response: z.discriminatedUnion("outcome", [
      z.strictObject({ outcome: z.literal("canceled") }),
      z.strictObject({
        outcome: z.literal("chosen"),
        profile: profileView,
        projects: movedProjects,
      }),
    ]),
  },
  "profiles.status": {
    request: z.strictObject({ id: z.uuid().nullable(), fresh: z.boolean() }),
    response: z.strictObject({ claude: accountStatus, codex: accountStatus }),
  },
  "profiles.limits": {
    request: z.strictObject({
      id: z.uuid().nullable(),
      tool: z.enum(profileTools),
      fresh: z.boolean(),
    }),
    response: z.strictObject({ limits: usageLimits.nullable() }),
  },
  "profiles.environment": {
    request: z.strictObject({ id: z.uuid() }),
    response: z.strictObject({
      set: z
        .array(
          z.tuple([
            z.string().min(1).max(200),
            z.string().max(profileLimits.folderChars),
            z.string().max(profileLimits.folderChars),
          ]),
        )
        .max(environmentEntries),
      removed: z.array(z.string().min(1).max(200)).max(environmentEntries),
    }),
  },
  "profiles.use": {
    request: z.strictObject({ projectId: z.uuid(), profileId: z.uuid().nullable() }),
    response: empty,
  },
  "interface.load": {
    request: empty,
    response: z.strictObject({ state: interfaceState, notice: z.string().max(300).nullable() }),
  },
  "interface.save": {
    request: z.strictObject({ state: interfaceState }),
    response: empty,
  },
  "projects.list": {
    request: z.strictObject({ only: watchedProjects.optional() }),
    response: z.strictObject({
      projects: z.array(projectView).max(200),
      reading: z.boolean(),
      notice: z.string().max(300).nullable(),
      dropped: z.array(z.string().min(1).max(300)).max(20),
    }),
  },
  "projects.choose": {
    request: empty,
    response: z.discriminatedUnion("outcome", [
      z.strictObject({ outcome: z.literal("added"), project: projectView }),
      z.strictObject({ outcome: z.literal("canceled") }),
    ]),
  },
  "projects.drop": {
    request: z.strictObject({ path: z.string().min(1).max(4096) }),
    response: z.strictObject({ project: projectView }),
  },
  "projects.remove": {
    request: z.strictObject({ projectId: z.uuid() }),
    response: z.strictObject({
      forgotWorkspaces: z.int().min(0).max(bridgeLimits.workspacesPerProject),
    }),
  },
  "projects.move": {
    request: z.strictObject({ projectId: z.uuid(), before: z.uuid().nullable() }),
    response: empty,
  },
  "looks.list": {
    request: empty,
    response: z.strictObject({ looks: z.array(projectLook).max(200) }),
  },
  "looks.save": {
    request: projectLook.omit({ image: true }),
    response: z.strictObject({ look: projectLook }),
  },
  "looks.choose-image": {
    request: lookOf,
    response: z.discriminatedUnion("outcome", [
      z.strictObject({ outcome: z.literal("chosen"), look: projectLook }),
      z.strictObject({ outcome: z.literal("canceled") }),
    ]),
  },
  "looks.clear-image": {
    request: lookOf,
    response: z.strictObject({ look: projectLook }),
  },
  "workspaces.prepare": {
    request: z.strictObject({ projectId: z.uuid() }),
    response: z.strictObject({
      name: workspaceName,
      start: startView,
      branches: z.array(startBranch).max(200),
    }),
  },
  "workspaces.create": {
    request: z.strictObject({
      operationId: z.uuid(),
      projectId: z.uuid(),
      name: workspaceName,
      start: startChoice,
    }),
    response: z.strictObject({ workspace: workspaceView }),
  },
  "workspaces.cancel": {
    request: z.strictObject({ operationId: z.uuid(), projectId: z.uuid() }),
    response: z.strictObject({ canceled: z.boolean() }),
  },
  "workspaces.inspect": {
    request: z.strictObject({ projectId: z.uuid(), workspaceId: z.uuid() }),
    response: z.strictObject({
      branch: z.string().min(1).max(255).nullable(),
      files: z
        .array(z.strictObject({ code: z.string().length(2), path: z.string().min(1).max(4096) }))
        .max(50),
      moreFiles: count,
      repositories: count,
      repositoryPaths: z.array(z.string().min(1).max(4096)).max(5),
      hidden: count.nullable(),
      submodules: z.enum(["none", "checked-out", "unknown"]),
      unfinished: z.boolean(),
      boundary: z.discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("clear") }),
        z.strictObject({ kind: z.literal("mount"), at: z.string().min(1).max(300) }),
        z.strictObject({
          kind: z.literal("unchecked"),
          why: z.enum(["unreadable", "limits", "late"]),
        }),
      ]),
      commits: lossView,
      sessions: z.int().min(0).max(bridgeLimits.terminals),
      locked: z.boolean(),
      fingerprint,
    }),
  },
  "workspaces.archive": {
    request: z.strictObject({ projectId: z.uuid(), workspaceId: z.uuid(), fingerprint }),
    response: z.strictObject({ leftover: z.string().min(1).max(200).nullable() }),
  },
  "workspaces.copy-branch": {
    request: z.strictObject({ workspace: workspaceRef }),
    response: empty,
  },
  "sessions.resumable": {
    request: z.strictObject({ workspace: workspaceRef }),
    response: z.strictObject({
      resumable: z.boolean(),
      unconfirmed: z.enum(["check", "restart"]).nullable(),
    }),
  },
  "sessions.closing": {
    request: z.strictObject({ id: terminalId }),
    response: z.strictObject({
      midTask: z.boolean(),
      unseen: z.boolean(),
      processes: z.int().min(0).max(processesLimits.rows).nullable(),
    }),
  },
  "changes.list": {
    request: z.strictObject({
      workspace: workspaceRef,
      view: changesView,
    }),
    response: z.strictObject({
      branch: z.string().min(1).max(255).nullable(),
      settledHead: fullOid.nullable(),
      base: z.string().min(1).max(255).nullable(),
      ahead: count.nullable(),
      behind: count.nullable(),
      conflict: z
        .discriminatedUnion("kind", [
          z.strictObject({
            kind: z.literal("files"),
            files: z.int().min(1).max(1_000_000),
            names: z.array(changePath).max(changesLimits.conflictNames),
          }),
          z.strictObject({ kind: z.literal("old-git") }),
          z.strictObject({ kind: z.literal("slow") }),
          z.strictObject({ kind: z.literal("unchecked") }),
        ])
        .nullable(),
      commits: z
        .strictObject({
          entries: z
            .array(
              z.strictObject({
                oid: shortOid,
                subject: z.string().max(changesLimits.subjectChars),
              }),
            )
            .max(changesLimits.commits),
          more: z.boolean(),
          recent: z.boolean(),
        })
        .nullable(),
      changes: z.discriminatedUnion("kind", [
        z.strictObject({
          kind: z.literal("files"),
          files: z.array(changedFile).max(changesLimits.files),
          more: count,
          longPaths: count,
          untrackedLeftOut: z.boolean(),
        }),
        z.strictObject({
          kind: z.literal("unavailable"),
          reason: z.enum([
            "no-commits",
            "no-base",
            "main-workspace",
            "unrelated",
            "not-local",
            "too-many",
            "hung",
            "failed",
          ]),
        }),
      ]),
    }),
  },
  "changes.file": {
    request: z.strictObject({
      workspace: workspaceRef,
      view: changesView,
      path: changePath,
    }),
    response: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("text"), original: sideText, modified: sideText }),
      z.strictObject({ kind: z.literal("binary") }),
      z.strictObject({ kind: z.literal("large") }),
      z.strictObject({
        kind: z.literal("submodule"),
        from: shortOid.nullable(),
        to: shortOid.nullable(),
      }),
      z.strictObject({ kind: z.literal("repository") }),
      z.strictObject({ kind: z.literal("link") }),
      z.strictObject({ kind: z.literal("mode") }),
      z.strictObject({ kind: z.literal("unmerged") }),
      z.strictObject({ kind: z.literal("changing") }),
      z.strictObject({ kind: z.literal("hung") }),
      z.strictObject({ kind: z.literal("not-local") }),
      z.strictObject({ kind: z.literal("unreadable") }),
      z.strictObject({ kind: z.literal("not-utf8") }),
    ]),
  },
  "files.list": {
    request: z.strictObject({
      workspace: workspaceRef,
      folders: z.array(folderPath).min(1).max(filesLimits.folders),
    }),
    response: z.strictObject({
      folders: z
        .array(z.strictObject({ path: folderPath, listing: folderListing }))
        .max(filesLimits.folders),
    }),
  },
  "files.read": {
    request: z.strictObject({
      workspace: workspaceRef,
      path: filePath,
      known: fileStamp.nullable(),
    }),
    response: z.discriminatedUnion("kind", [
      z.strictObject({
        kind: z.literal("text"),
        text: z.string().max(changesLimits.sideBytes),
        stamp: fileStamp,
      }),
      z.strictObject({
        kind: z.literal("link"),
        text: z.string().max(changesLimits.linkChars),
        stamp: fileStamp,
      }),
      z.strictObject({
        kind: z.literal("image"),
        type: imageType,
        data: z
          .string()
          .regex(/^[A-Za-z0-9+/]*={0,2}$/)
          .max(filesLimits.imageBase64Chars),
        stamp: fileStamp,
      }),
      z.strictObject({ kind: z.enum(["binary", "large", "not-utf8"]), stamp: fileStamp }),
      z.strictObject({ kind: z.literal("same") }),
      z.strictObject({ kind: z.enum(["gone", "changing", "hung", "unreadable"]) }),
    ]),
  },
  "files.find": {
    request: z.strictObject({
      workspace: workspaceRef,
      query: z.string().min(1).max(filesLimits.queryChars),
    }),
    response: z.discriminatedUnion("kind", [
      z.strictObject({
        kind: z.literal("found"),
        paths: z.array(filePath).max(filesLimits.findResults),
      }),
      z.strictObject({ kind: z.enum(["too-many", "hung", "failed"]) }),
    ]),
  },
  "pullRequest.read": {
    request: z.strictObject({
      workspace: workspaceRef,
      detail: z.boolean(),
      fresh: z.boolean().optional(),
    }),
    response: pullRequestAnswer,
  },
  "pullRequest.log": {
    request: z.strictObject({ workspace: workspaceRef, job: digits }),
    response: z.discriminatedUnion("kind", [
      z.strictObject({
        kind: z.literal("lines"),
        lines: z
          .array(z.string().max(pullRequestLimits.logLineChars))
          .max(pullRequestLimits.logLines),
        more: z.boolean(),
      }),
      z.strictObject({ kind: z.literal("empty") }),
      z.strictObject({ kind: z.literal("too-large") }),
      z.strictObject({ kind: z.literal("unavailable"), reason: pullRequestTrouble }),
    ]),
  },
  "processes.list": {
    request: empty,
    response: processList,
  },
  "processes.stop": {
    request: processStopped,
    response: empty,
  },
  "window.frame": { request: empty, response: windowFrame },
  "window.zoom": { request: z.strictObject({ step: zoomStep }), response: empty },
  "updates.state": { request: empty, response: updateState },
  "updates.check": { request: empty, response: empty },
  "updates.restart": { request: empty, response: empty },
  "cloud.state": {
    request: z.strictObject({ look: z.literal(true).optional() }),
    response: cloudView,
  },
  "cloud.connect": { request: empty, response: empty },
  "cloud.cancel": { request: empty, response: empty },
  "cloud.sign-out": { request: empty, response: empty },
  "cloud.processes": { request: z.strictObject({ copy: z.uuid() }), response: processList },
  "cloud.stop-process": {
    request: processStopped.extend({ copy: z.uuid() }),
    response: empty,
  },
  "cloud.base": { request: z.strictObject({ region: cloudRegion }), response: empty },
  "cloud.repository": {
    request: z.strictObject({ projectId: z.uuid() }),
    response: z.strictObject({ repository: githubRepository.nullable() }),
  },
  "cloud.add": {
    request: z.strictObject({
      repository: githubRepository,
      agent: agentId,
      size: cloudSize,
      quiet: cloudQuiet,
      setup: setupCommand,
    }),
    response: z.strictObject({ id: z.uuid() }),
  },
  "cloud.add-deck": { request: empty, response: z.strictObject({ id: z.uuid() }) },
  "cloud.act": {
    request: z.strictObject({
      copy: z.uuid(),
      act: cloudAct,
      unpushed: z.string().max(200),
      size: cloudSize.nullable(),
      madeAt: z.int().nonnegative(),
      since: z.int().nonnegative(),
    }),
    response: empty,
  },
  "cloud.tune": {
    request: z
      .strictObject({ ...tuneShape, run: copyRun })
      .refine(tunesSomething)
      .refine(isSeenNetwork),
    response: empty,
  },
  "cloud.setup": {
    request: z.strictObject({ ...setupShape, run: copyRun }),
    response: saveAnswer,
  },
  "cloud.variables": {
    request: z.strictObject({ ...variablesShape, run: copyRun }),
    response: saveAnswer,
  },
  "cloud.end": {
    request: z.strictObject({ copy: z.uuid(), session: terminalId }),
    response: empty,
  },
  "cloud.deploy": { request: empty, response: empty },
  "cloud.agent": { request: z.strictObject({ agent: agentId }), response: empty },
  "cloud.team": {
    request: z.strictObject({ team: cloudTeamId, people: cloudPeople.nullable() }),
    response: empty,
  },
  "cloud.clone": {
    request: z.strictObject({ repository: githubRepository }),
    response: z.discriminatedUnion("outcome", [
      z.strictObject({
        outcome: z.literal("cloned"),
        project: projectView,
        folder: z.string().min(1).max(4096),
      }),
      z.strictObject({ outcome: z.literal("canceled") }),
    ]),
  },
  "cloud.clone-cancel": { request: empty, response: empty },
  "watch.start": { request: empty, response: z.strictObject({ live: watchedProjects }) },
  "deck.prepare": {
    request: empty,
    response: z.strictObject({ folder: z.string().min(1).max(4096) }),
  },
  "deck.reveal": { request: empty, response: empty },
  "extensions.list": {
    request: empty,
    response: extensionList.extend({ notice: z.string().max(300).nullable() }),
  },
  "extensions.add-folder": {
    request: empty,
    response: extensionList.extend({ added: z.boolean(), asks: extensionId.nullable() }),
  },
  "extensions.add-github": {
    request: z.strictObject({ repository: githubRepository, tag: releaseTag.nullable() }),
    response: extensionList.extend({ asks: extensionId.nullable() }),
  },
  "extensions.check-updates": {
    request: z.strictObject({ id: extensionId.nullable() }),
    response: z.strictObject({
      updates: z
        .array(z.strictObject({ id: extensionId, tag: releaseTag }))
        .max(installedExtensions),
    }),
  },
  "extensions.update": {
    request: z.strictObject({ id: extensionId }),
    response: extensionList.extend({ asks: extensionId.nullable() }),
  },
  "extensions.project-data": {
    request: z.strictObject({ projectId: z.uuid() }),
    response: z.strictObject({ held: z.boolean() }),
  },
  "extensions.set-on": {
    request: z.strictObject({ id: extensionId, on: z.boolean() }),
    response: extensionList,
  },
  "extensions.move": {
    request: z.strictObject({ id: extensionId, by: z.union([z.literal(-1), z.literal(1)]) }),
    response: extensionList,
  },
  "extensions.remove": { request: z.strictObject({ id: extensionId }), response: extensionList },
  "extensions.reload": { request: z.strictObject({ id: extensionId }), response: extensionList },
  "extensions.reveal": { request: z.strictObject({ id: extensionId }), response: empty },
  "extensions.watch": {
    request: z.strictObject({
      ids: z.array(extensionId).max(installedExtensions),
      context: viewContext,
    }),
    response: empty,
  },
  "extensions.views-hidden": { request: z.strictObject({ ask: z.uuid() }), response: empty },
  "extensions.store-read": {
    request: z.strictObject({ ...storePlace, name: storeName }),
    response: z.strictObject({ text: storeText.nullable() }),
  },
  "extensions.store-write": {
    request: z.strictObject({ ...storePlace, name: storeName, text: storeText }),
    response: empty,
  },
  "extensions.store-list": {
    request: z.strictObject(storePlace),
    response: z.strictObject({ names: z.array(storeName).max(1000) }),
  },
  "extensions.store-remove": {
    request: z.strictObject({ ...storePlace, name: storeName }),
    response: empty,
  },
  "extensions.helper-send": {
    request: z.strictObject({ id: extensionId, text: storeText }),
    response: empty,
  },
  "extensions.helper-restart": { request: z.strictObject({ id: extensionId }), response: empty },
  "inbox.dismiss": {
    request: z.union([
      z.strictObject({ session: terminalId }),
      z.strictObject({ pullRequest: workspaceRef }),
    ]),
    response: empty,
  },
  "links.open": {
    request: z.strictObject({ url: z.string().min(1).max(bridgeLimits.linkChars) }),
    response: empty,
  },
  "terminal.start": {
    request: z.discriminatedUnion("program", [
      z.strictObject({
        id: terminalId,
        program: z.literal("claude"),
        workspace: workspaceRef,
        resume: z.boolean(),
        firstMessage: firstMessage.optional(),
        cols,
        rows,
      }),
      z.strictObject({
        id: terminalId,
        program: z.literal("codex"),
        workspace: workspaceRef,
        resume: z.boolean(),
        firstMessage: firstMessage.optional(),
        cols,
        rows,
      }),
      z.strictObject({
        id: terminalId,
        program: z.literal("grok"),
        workspace: workspaceRef,
        resume: z.boolean(),
        firstMessage: firstMessage.optional(),
        cols,
        rows,
      }),
      z.strictObject({
        id: terminalId,
        program: z.literal("custom"),
        agent: customAgentId,
        workspace: workspaceRef,
        resume: z.boolean(),
        firstMessage: firstMessage.optional(),
        cols,
        rows,
      }),
      z.strictObject({
        id: terminalId,
        program: z.literal("sign-in"),
        profile: z.uuid(),
        tool: z.enum(profileTools),
        cols,
        rows,
      }),
      z.strictObject({
        id: terminalId,
        program: z.literal("cloud-github"),
        copy: z.uuid(),
        cols,
        rows,
      }),
      z.strictObject({ id: terminalId, program: z.literal("cloud-base"), cols, rows }),
      z.strictObject({
        id: terminalId,
        program: z.literal("shell"),
        workspace: workspaceRef,
        cols,
        rows,
      }),
    ]),
    response: z.strictObject({ windowsPty: windowsPty.nullable(), driven: z.boolean() }),
  },
  "terminal.write": {
    request: z.strictObject({
      id: terminalId,
      data: z.string().min(1).max(bridgeLimits.terminalWriteChars),
    }),
    response: empty,
  },
  "terminal.resize": {
    request: z.strictObject({ id: terminalId, cols, rows }),
    response: empty,
  },
  "terminal.close": {
    request: z.strictObject({ id: terminalId }),
    response: empty,
  },
  "terminal.ack": {
    request: z.strictObject({
      id: terminalId,
      chars: z.int().min(1).max(bridgeLimits.terminalOutputChars),
    }),
    response: empty,
  },
};

export const bridgeEvents = {
  "workspaces.step": z.strictObject({
    operationId: z.uuid(),
    step: creationStep,
    state: z.enum(["running", "done", "failed", "undone"]),
    detail: z.string().min(1).max(300).nullable(),
  }),
  "terminal.data": z.strictObject({
    id: terminalId,
    data: z.string().min(1).max(bridgeLimits.terminalOutputChars),
  }),
  "terminal.exit": z.strictObject({
    id: terminalId,
    exitCode: z
      .int()
      .min(-(2 ** 31))
      .max(2 ** 32 - 1),
    ending: sessionEnding,
  }),
  "terminal.line": z.strictObject({ id: terminalId, open: z.boolean() }),
  "sessions.status": z.strictObject({
    id: terminalId,
    status: sessionStatus,
    failure: turnFailure.nullable(),
    hooksOff: z.boolean(),
    reported: z.boolean(),
  }),
  "sessions.work": z.strictObject({
    id: terminalId,
    places: z
      .array(
        z.strictObject({
          workspace: workspaceKey,
          active: z.boolean(),
          at: z.number().int().nonnegative(),
          file: z.string().max(4096).nullable(),
        }),
      )
      .max(64),
  }),
  "notices.open": z.strictObject({ workspace: workspaceRef }),
  "window.frame": windowFrame,
  "window.settings": empty,
  "updates.changed": updateState,
  "cloud.changed": cloudView,
  "projects.read": empty,
  "watch.changed": z.strictObject({ changed: watchedProjects, live: watchedProjects }),
  "extensions.changed": extensionList,
  "extensions.store-changed": z.strictObject({ ...storePlace, name: storeName }),
  "extensions.hide-views": z.strictObject({ ask: z.uuid(), id: extensionId.nullable() }),
  "extensions.helper-message": z.discriminatedUnion("kind", [
    z.strictObject({ id: extensionId, kind: z.literal("message"), text: storeText }),
    z.strictObject({ id: extensionId, kind: z.literal("exit") }),
  ]),
  "pullRequests.needing": z.strictObject({
    needing: z
      .array(
        z.strictObject({
          workspace: workspaceRef,
          needs: z.array(pullRequestNeed).min(1).max(3),
        }),
      )
      .max(bridgeLimits.workspacesNeeding),
  }),
};

export const bridgeErrorCode = z.enum([
  "unknown-channel",
  "invalid-request",
  "refused-sender",
  "not-found",
  "tool-missing",
  "limit",
  "refused",
  "failed",
]);

export function bridgeResultSchema<T extends z.ZodType>(value: T) {
  return z.discriminatedUnion("ok", [
    z.strictObject({ ok: z.literal(true), value }),
    z.strictObject({
      ok: z.literal(false),
      error: z.strictObject({
        code: bridgeErrorCode,
        message: z.string().max(bridgeLimits.messageChars),
      }),
    }),
  ]);
}
