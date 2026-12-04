import { createHash, timingSafeEqual } from "node:crypto";
import { open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ghLogin } from "../../shared/bridge-contract.ts";
import { setupGitUsesGhSignedOut, setupGithubStale } from "../../shared/profiles.ts";
import { isMissing } from "../platform/file-system.ts";
import { exitOfTool, runTool } from "../platform/tools.ts";
import { emptyOverlay, type Overlay } from "./profile-environment.ts";

const hostsLimit = 64 * 1024;
const proofTimeoutMs = 20_000;
const proofOutputLimit = 1024;

async function readHostsFile(folder: string): Promise<string | null | undefined> {
  try {
    const handle = await open(join(folder, "hosts.yml"), "r");
    try {
      const buffer = Buffer.alloc(hostsLimit + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      return bytesRead > hostsLimit ? undefined : buffer.toString("utf8", 0, bytesRead);
    } finally {
      await handle.close();
    }
  } catch (error) {
    return isMissing(error) ? null : undefined;
  }
}

async function readHosts(folder: string): Promise<string | undefined> {
  const read = await readHostsFile(folder);
  return read ?? undefined;
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

function blockUnder(lines: readonly string[], at: number): string[] {
  const parent = indentOf(lines[at] ?? "");
  const block: string[] = [];
  for (const line of lines.slice(at + 1)) {
    if (indentOf(line) <= parent) break;
    block.push(line);
  }
  return block;
}

function keyAt(block: readonly string[], matches: (key: string) => boolean): number {
  const depth = indentOf(block[0] ?? "");
  return block.findIndex((line) => {
    if (indentOf(line) !== depth) return false;
    const key = /^(.+?):(\s|$)/u.exec(line.trim())?.[1];
    return key !== undefined && matches(key);
  });
}

function scalarIn(block: readonly string[], key: string): string | undefined {
  const at = keyAt(block, (found) => found === key);
  if (at === -1) return undefined;
  return (
    block[at]
      ?.trim()
      .slice(key.length + 1)
      .trim() ?? ""
  );
}

const plain = "[A-Za-z0-9._@/+=~-]+";
const quoted = '"[A-Za-z0-9-]+"';
const ghLine = new RegExp(`^( *)([A-Za-z0-9._-]+|${quoted}):(?: (${plain}|${quoted}))?$`, "u");
const notString =
  /^(~|null|Null|NULL|true|True|TRUE|false|False|FALSE|[-+]?\.(inf|Inf|INF)|\.(nan|NaN|NAN)|[-+]?[0-9][0-9_]*(\.[0-9_]*)?([eE][-+]?[0-9]+)?|[-+]?\.[0-9]+([eE][-+]?[0-9]+)?|0[xob][0-9a-fA-F_]+|[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}.*|<<)$/u;

function decoded(scalar: string | undefined): string | undefined {
  if (scalar === undefined) return undefined;
  if (scalar.startsWith('"')) return scalar.slice(1, -1);
  return notString.test(scalar) ? undefined : scalar;
}

function ghShaped(lines: readonly string[]): string[] | undefined {
  let step: number | undefined;
  const keys: Set<string>[] = [];
  let opens = true;
  const shaped: string[] = [];
  for (const line of lines) {
    const match = ghLine.exec(line);
    if (match === null) return undefined;
    const indent = match[1] ?? "";
    step ??= indent.length > 0 ? indent.length : undefined;
    if (indent.length > 0 && (step === undefined || indent.length % step !== 0)) return undefined;
    const level = indent.length === 0 || step === undefined ? 0 : indent.length / step;
    if (level > keys.length || (level === keys.length && !opens)) return undefined;
    if (level === keys.length) keys.push(new Set());
    else keys.length = level + 1;
    const seen = keys[level];
    const key = decoded(match[2]);
    const value = decoded(match[3]);
    if (key === undefined || seen === undefined || seen.has(key)) return undefined;
    if (match[3] !== undefined && value === undefined) return undefined;
    seen.add(key);
    opens = value === undefined;
    shaped.push(`${indent}${key}:${value === undefined ? "" : ` ${value}`}`);
  }
  return shaped;
}

function shapedLines(text: string): string[] | undefined {
  return ghShaped(text.split(/\r?\n/u).filter((line) => line.trim() !== "" && !/^ *#/u.test(line)));
}

function githubBlock(text: string): string[] | undefined {
  const lines = shapedLines(text);
  const start = lines?.indexOf("github.com:") ?? -1;
  return lines === undefined || start === -1 ? undefined : blockUnder(lines, start);
}

export function githubUserIn(text: string): string | undefined {
  const block = githubBlock(text);
  if (block === undefined || block.length === 0) return undefined;
  const login = scalarIn(block, "user");
  return login !== undefined && ghLogin.test(login) ? login : undefined;
}

function sameSecret(one: string, other: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(one), digest(other));
}

export function tokensAgreeIn(text: string, login: string): boolean {
  const block = githubBlock(text);
  if (block === undefined) return false;
  const active = scalarIn(block, "oauth_token") ?? "";
  const usersAt = keyAt(block, (key) => key === "users");
  const users = usersAt === -1 ? [] : blockUnder(block, usersAt);
  const names = users
    .filter((line) => indentOf(line) === indentOf(users[0] ?? ""))
    .map((line) => line.trim().split(":")[0]?.toLowerCase());
  if (new Set(names).size !== names.length) return false;
  const userAt = keyAt(users, (key) => key === login);
  const own = userAt === -1 ? undefined : scalarIn(blockUnder(users, userAt), "oauth_token");
  if (own === undefined) return active === "";
  return active !== "" && sameSecret(active, own);
}

export async function githubUser(folder: string): Promise<string | undefined> {
  const text = await readHosts(folder);
  return text === undefined ? undefined : githubUserIn(text);
}

export function sameLogin(one: string | undefined, other: string | undefined): boolean {
  return other !== undefined && one?.toLowerCase() === other.toLowerCase();
}

async function holdsCredential(overlay: Overlay, login: string): Promise<boolean> {
  try {
    const code = await exitOfTool(
      "gh",
      ["auth", "token", "--hostname", "github.com", "--user", login],
      { overlay, timeoutMs: proofTimeoutMs },
    );
    return code === 0;
  } catch {
    return false;
  }
}

export async function githubVouched(
  overlay: Overlay,
  folder: string,
  proven: string | undefined,
): Promise<boolean> {
  if (proven === undefined) return false;
  const text = await readHosts(folder);
  const user = text === undefined ? undefined : githubUserIn(text);
  if (text === undefined || user === undefined || !sameLogin(user, proven)) return false;
  if (!tokensAgreeIn(text, user)) return false;
  return holdsCredential(overlay, user);
}

const ghHelper = /(^|[\s/\\'"!])gh(\.exe)?['"]?\s+auth\s+git-credential(\s|$)/u;

async function setupGitUsesGh(): Promise<boolean> {
  try {
    const run = await runTool(
      "git",
      ["config", "--null", "--get-regexp", "^credential\\..*helper$"],
      { cwd: tmpdir(), timeoutMs: proofTimeoutMs, outputLimit: hostsLimit },
    );
    if (run === undefined) return true;
    if (run.exitCode === 1 && run.stdout === "") return false;
    if (run.exitCode !== 0) return true;
    return run.stdout.split("\0").some((record) => {
      const at = record.indexOf("\n");
      const key = record.slice(0, at).toLowerCase();
      const forGithub = key === "credential.helper" || /github\.com|\*/u.test(key);
      return at !== -1 && forGithub && ghHelper.test(record.slice(at + 1));
    });
  } catch {
    return true;
  }
}

export async function yourGithubRefusal(folder: string): Promise<string | undefined> {
  const read = await readHostsFile(folder);
  if (read === undefined) return setupGithubStale;
  const lines = read === null ? [] : shapedLines(read);
  if (lines === undefined) return setupGithubStale;
  if (!lines.some((line) => line.startsWith("github.com:"))) {
    return (await setupGitUsesGh()) ? setupGitUsesGhSignedOut : undefined;
  }
  const user = read === null ? undefined : githubUserIn(read);
  if (user === undefined || !(await githubVouched(emptyOverlay, folder, user))) {
    return setupGithubStale;
  }
  return undefined;
}

export async function proveGithub(overlay: Overlay, folder: string): Promise<string | undefined> {
  let answered: string | undefined;
  try {
    const run = await runTool("gh", ["api", "user", "--jq", ".login"], {
      overlay,
      timeoutMs: proofTimeoutMs,
      outputLimit: proofOutputLimit,
    });
    const login = run?.exitCode === 0 ? run.stdout.trim() : "";
    answered = ghLogin.test(login) ? login : undefined;
  } catch {
    answered = undefined;
  }
  const named = await githubUser(folder);
  return sameLogin(answered, named) ? named : undefined;
}
