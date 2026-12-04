import { stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { z } from "zod";
import {
  bridgeRequests,
  type AccountStatus,
  type BridgeResponse,
} from "../../shared/bridge-contract.ts";
import { profileLimits, type ProfileTool } from "../../shared/profiles.ts";
import { askTool, runTool, type ToolRun } from "../platform/tools.ts";
import { shownFolder } from "../projects/project-list.ts";
import { githubVouched } from "./gh-hosts.ts";
import { authStatusArguments, keepsProfilesApart, versionNumber } from "../tools/tool-check.ts";
import { parseGhAuthStatus } from "../tools/gh-auth.ts";
import { folderVariables, type Overlay } from "./profile-environment.ts";
import { yourFolders, type YourFolders } from "./your-folders.ts";

export type StatusAnswer = BridgeResponse<"profiles.status">;
type States = AccountStatus["state"];
type Found = { [S in States]: Omit<Extract<AccountStatus, { state: S }>, "shown"> }[States];
export interface CodexAccount {
  account: string | null;
  detail: string | null;
}
interface StatusReaderOptions {
  version: string;
  folders?: () => Promise<YourFolders>;
  show?: (folder: string) => string;
}

const readTimeoutMs = 20_000;
const appServerTimeoutMs = 10_000;
const outputLimit = 64 * 1024;
const textLimit = 300;
const methodWords: Readonly<Record<string, string>> = {
  api_key: "API key",
  oauth_token: "OAuth token",
  api_key_helper: "Key helper",
  third_party: "Cloud provider",
};
const looseText = z.string().nullish().catch(undefined);
const claudeAnswer = z.looseObject({
  loggedIn: z.boolean().optional(),
  authMethod: z.string().optional(),
  email: looseText,
  orgName: looseText,
  subscriptionType: looseText,
  configDirectory: looseText,
});
const appServerAnswer = z.looseObject({
  id: z.literal(2),
  result: z.looseObject({
    account: z.union([
      z.looseObject({ type: z.literal("chatgpt"), email: looseText, planType: looseText }),
      z.looseObject({ type: z.literal("apiKey") }),
      z.null(),
    ]),
  }),
});
const commitsSchema = bridgeRequests["profiles.status"].response.shape.commits;

function shown(text: string | null | undefined): string | null {
  if (text === undefined || text === null) return null;
  const trimmed = text.trim();
  if (trimmed === "" || trimmed.length > textLimit || /\p{Cc}/u.test(trimmed)) return null;
  return trimmed;
}

function capitalized(text: string | null | undefined): string | null {
  const plain = shown(text);
  return plain === null ? null : `${plain.charAt(0).toUpperCase()}${plain.slice(1)}`;
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function tooLong(run: ToolRun): boolean {
  return Buffer.byteLength(run.stdout) + Buffer.byteLength(run.stderr) > outputLimit;
}

function folderText(folder: string | null | undefined, fallback: string): string {
  return folder !== null &&
    folder !== undefined &&
    folder !== "" &&
    folder.length <= profileLimits.folderChars
    ? folder
    : fallback;
}

async function isFolder(path: string): Promise<boolean> {
  return stat(path).then(
    (found) => found.isDirectory(),
    () => false,
  );
}

async function ran(
  read: () => Promise<ToolRun | undefined>,
): Promise<ToolRun | "missing" | "failed"> {
  try {
    return (await read()) ?? "missing";
  } catch (error) {
    console.error(error instanceof Error ? error.message : "A sign-in check failed");
    return "failed";
  }
}

async function claudeStatus(overlay: Overlay, folder: string): Promise<Found> {
  const cwd = (await isFolder(folder)) ? folder : tmpdir();
  const run = await ran(() =>
    runTool("claude", ["auth", "status"], {
      overlay,
      cwd,
      asSession: true,
      timeoutMs: readTimeoutMs,
      outputLimit,
    }),
  );
  if (run === "missing") return { state: "missing" };
  if (run === "failed") return { state: "unknown", folder };
  return parseClaudeStatus(run, folder);
}

async function codexStatus(overlay: Overlay, folder: string, version: string): Promise<Found> {
  const run = await ran(() =>
    runTool("codex", ["login", "status"], {
      overlay,
      asSession: true,
      timeoutMs: readTimeoutMs,
      outputLimit,
    }),
  );
  if (run === "missing") return { state: "missing" };
  const login = run === "failed" ? "unknown" : parseCodexLogin(run);
  if (login === "unknown") return { state: "unknown", folder };
  if (login === "signed-out") return { state: "signed-out", folder };
  const found = await readCodexAccount(overlay, { version, timeoutMs: appServerTimeoutMs });
  return { state: "signed-in", account: null, detail: null, ...found, folder };
}

async function ghStatus(
  overlay: Overlay,
  folder: string,
  own: boolean,
  proven: string | undefined,
): Promise<Found> {
  const options = { overlay, timeoutMs: readTimeoutMs, outputLimit };
  const versionRun = await ran(() => runTool("gh", ["--version"], options));
  if (versionRun === "missing") return { state: "missing" };
  const version =
    versionRun === "failed" || versionRun.exitCode !== 0
      ? ""
      : versionNumber(versionRun.stdout.split(/\r?\n/, 1)[0] ?? "");
  if (own && !keepsProfilesApart(version)) return { state: "needs-update", folder };
  if (version === "") return { state: "unknown", folder };
  if (own && !(await githubVouched(overlay, folder, proven))) {
    return { state: "signed-out", folder };
  }
  const args = [...authStatusArguments(version), ...(own ? ["--hostname", "github.com"] : [])];
  const run = await ran(() => runTool("gh", args, options));
  if (run === "missing") return { state: "missing" };
  if (run === "failed" || tooLong(run)) return { state: "unknown", folder };
  const signIn = parseGhAuthStatus(run);
  if (signIn.state === "signed-in") {
    return { state: "signed-in", account: signIn.account, detail: signIn.host, folder };
  }
  return signIn.state === "none" ? { state: "signed-out", folder } : { state: "unknown", folder };
}

async function globalSetting(key: string): Promise<string | undefined> {
  const run = await ran(() =>
    runTool("git", ["config", "--global", "--includes", "--get", key], {
      timeoutMs: readTimeoutMs,
      outputLimit,
    }),
  );
  if (typeof run === "string" || run.exitCode !== 0) return undefined;
  return run.stdout.trim();
}

async function commitsOf(id: string | null, overlay: Overlay): Promise<StatusAnswer["commits"]> {
  const configured = (key: string) => overlay.gitConfig.find(([name]) => name === key)?.[1];
  const [name, email] =
    id === null
      ? await Promise.all([globalSetting("user.name"), globalSetting("user.email")])
      : [configured("user.name"), configured("user.email")];
  const parsed = commitsSchema.safeParse(
    name === undefined || email === undefined ? null : { name, email },
  );
  return parsed.success ? parsed.data : null;
}

export function parseClaudeStatus(run: ToolRun, folder: string): Found {
  if (tooLong(run)) return { state: "unknown", folder };
  if (run.exitCode === 1) return { state: "signed-out", folder };
  const parsed = claudeAnswer.safeParse(parsedJson(run.stdout));
  if (run.exitCode !== 0 || !parsed.success) return { state: "unknown", folder };
  const answer = parsed.data;
  const shownFolder = folderText(answer.configDirectory, folder);
  if (answer.loggedIn === false || answer.authMethod === "none") {
    return { state: "signed-out", folder: shownFolder };
  }
  if (answer.loggedIn !== true && answer.authMethod === undefined) {
    return { state: "unknown", folder };
  }
  const method = answer.authMethod === undefined ? undefined : methodWords[answer.authMethod];
  return {
    state: "signed-in",
    account: shown(answer.email),
    detail: shown(answer.orgName) ?? capitalized(answer.subscriptionType) ?? method ?? null,
    folder: shownFolder,
  };
}

export function parseCodexLogin(run: ToolRun): "signed-in" | "signed-out" | "unknown" {
  if (tooLong(run)) return "unknown";
  if (run.exitCode === 0) return "signed-in";
  return run.exitCode === 1 ? "signed-out" : "unknown";
}

export async function readCodexAccount(
  overlay: Overlay,
  { version, timeoutMs }: { version: string; timeoutMs: number },
): Promise<CodexAccount | undefined> {
  const messages = [
    { id: 1, method: "initialize", params: { clientInfo: { name: "satellite", version } } },
    { method: "initialized" },
    { id: 2, method: "account/read", params: { refreshToken: false } },
  ];
  try {
    const line = await askTool("codex", ["app-server"], {
      overlay,
      asSession: true,
      cwd: tmpdir(),
      lines: messages.map((message) => JSON.stringify(message)),
      answers: (text) => z.looseObject({ id: z.literal(2) }).safeParse(parsedJson(text)).success,
      timeoutMs,
      outputLimit,
    });
    const parsed = appServerAnswer.safeParse(line === undefined ? undefined : parsedJson(line));
    if (!parsed.success) return undefined;
    const { account } = parsed.data.result;
    if (account === null) return undefined;
    if (account.type === "apiKey") return { account: null, detail: "API key" };
    return { account: shown(account.email), detail: capitalized(account.planType) };
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Codex's app server failed");
    return undefined;
  }
}

function withShown(found: Found, show: (folder: string) => string): AccountStatus {
  if (found.state === "same" || found.state === "missing") return found;
  if (found.state === "unknown") {
    return { ...found, shown: found.folder === null ? null : show(found.folder) };
  }
  return { ...found, shown: show(found.folder) };
}

interface Joined {
  proof: string | undefined;
  promise: Promise<Found>;
}

export function createStatusReader({
  version,
  folders = yourFolders,
  show = shownFolder,
}: StatusReaderOptions): {
  read(
    id: string | null,
    overlay: Overlay,
    fresh?: boolean,
    ghAccount?: string,
  ): Promise<StatusAnswer>;
} {
  const inFlight = new Map<string, Joined>();
  const waiting = new Map<string, Joined>();
  const joined = (
    tool: ProfileTool,
    folder: string,
    proof: string | undefined,
    fresh: boolean,
    ask: () => Promise<Found>,
  ) => {
    const key = JSON.stringify([tool, folder]);
    const queued = waiting.get(key);
    if (queued !== undefined && queued.proof === proof) return queued.promise;
    const running = inFlight.get(key);
    if (queued === undefined && running !== undefined && running.proof === proof && !fresh) {
      return running.promise;
    }
    const begin = () => {
      const started: Promise<Found> = ask().finally(() => {
        if (inFlight.get(key)?.promise === started) inFlight.delete(key);
      });
      inFlight.set(key, { proof, promise: started });
      return started;
    };
    const before = queued ?? running;
    if (before === undefined) return begin();
    const next: Promise<Found> = before.promise
      .catch(() => undefined)
      .then(() => {
        if (waiting.get(key)?.promise === next) waiting.delete(key);
        return begin();
      });
    waiting.set(key, { proof, promise: next });
    return next;
  };
  const statusOf = async (
    tool: ProfileTool,
    id: string | null,
    overlay: Overlay,
    fresh: boolean,
    ghAccount: string | undefined,
  ): Promise<AccountStatus> => {
    const own = overlay.set[folderVariables[tool]];
    if (id !== null && own === undefined) return { state: "same" };
    const folder = own ?? (await folders())[tool];
    const asks = {
      claude: () => claudeStatus(overlay, folder),
      codex: () => codexStatus(overlay, folder, version),
      gh: () => ghStatus(overlay, folder, own !== undefined, ghAccount),
    };
    return withShown(await joined(tool, folder, ghAccount, fresh, asks[tool]), show);
  };
  return {
    async read(id, overlay, fresh = false, ghAccount) {
      const [claude, codex, gh, commits] = await Promise.all([
        statusOf("claude", id, overlay, fresh, undefined),
        statusOf("codex", id, overlay, fresh, undefined),
        statusOf("gh", id, overlay, fresh, ghAccount),
        commitsOf(id, overlay),
      ]);
      return { claude, codex, gh, commits };
    },
  };
}
