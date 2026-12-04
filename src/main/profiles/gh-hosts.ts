import { createHash, timingSafeEqual } from "node:crypto";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { ghLogin } from "../../shared/bridge-contract.ts";
import { exitOfTool, runTool } from "../platform/tools.ts";
import type { Overlay } from "./profile-environment.ts";

const hostsLimit = 64 * 1024;
const proofTimeoutMs = 20_000;
const proofOutputLimit = 1024;

async function readHosts(folder: string): Promise<string | undefined> {
  try {
    const handle = await open(join(folder, "hosts.yml"), "r");
    try {
      const buffer = Buffer.alloc(hostsLimit + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      return bytesRead > hostsLimit ? undefined : buffer.toString("utf8", 0, bytesRead);
    } finally {
      await handle.close();
    }
  } catch {
    return undefined;
  }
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

function unquoted(value: string): string {
  return value.trim().replace(/^(["'])(.*)\1$/u, "$2");
}

function keyAt(block: readonly string[], matches: (key: string) => boolean): number {
  const depth = indentOf(block[0] ?? "");
  return block.findIndex((line) => {
    if (indentOf(line) !== depth) return false;
    const key = /^(.+?):(\s|$)/u.exec(line.trim())?.[1];
    return key !== undefined && matches(unquoted(key));
  });
}

function scalarIn(block: readonly string[], key: string): string | undefined {
  const at = keyAt(block, (found) => found === key);
  if (at === -1) return undefined;
  return unquoted(block[at]?.trim().slice(key.length + 1) ?? "");
}

const unparsedStart = /^[-?{}[\]&*!|>%@`,#]/u;

function plainScalar(text: string): boolean {
  if (text.startsWith('"')) return /^"[^"\\]*"$/u.test(text);
  if (text.startsWith("'")) return /^'[^']*'$/u.test(text);
  return !unparsedStart.test(text) && !/(:\s|\s#|["'])/u.test(text);
}

function entryOf(line: string): { key: string; value: string } | undefined {
  const trimmed = line.trim();
  const separator = /:(\s|$)/u.exec(trimmed);
  if (separator === null) return undefined;
  const key = trimmed.slice(0, separator.index);
  const value = trimmed.slice(separator.index + 1).trim();
  if (key === "" || !plainScalar(key) || (value !== "" && !plainScalar(value))) return undefined;
  return { key: unquoted(key), value };
}

function plainBlock(block: readonly string[]): boolean {
  const depths: number[] = [];
  const keys: Set<string>[] = [];
  let opens = true;
  for (const line of block) {
    if (/^ *\t/u.test(line)) return false;
    const entry = entryOf(line);
    if (entry === undefined) return false;
    const depth = indentOf(line);
    const top = depths.at(-1);
    if (top === undefined || depth > top) {
      if (!opens) return false;
      depths.push(depth);
      keys.push(new Set());
    } else {
      while ((depths.at(-1) ?? -1) > depth) {
        depths.pop();
        keys.pop();
      }
      if (depths.at(-1) !== depth) return false;
    }
    const seen = keys.at(-1);
    if (seen === undefined || seen.has(entry.key)) return false;
    seen.add(entry.key);
    opens = entry.value === "";
  }
  return true;
}

function githubBlock(text: string): string[] | undefined {
  const lines = text
    .split(/\r?\n/u)
    .filter((line) => line.trim() !== "" && !line.trimStart().startsWith("#"));
  if (lines.some((line) => /^(---|\.\.\.)(\s|$)/u.test(line))) return undefined;
  const named = (line: string) =>
    indentOf(line) === 0 && /^(["']?)github\.com\1\s*:/u.test(line.trim());
  const start = lines.findIndex(named);
  if (start === -1 || lines.filter(named).length > 1) return undefined;
  if (!/^["']?github\.com["']?:\s*$/u.test(lines[start] ?? "")) return undefined;
  const block = blockUnder(lines, start);
  return plainBlock(block) ? block : undefined;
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
  const userAt = keyAt(users, (key) => sameLogin(key, login));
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
  if (text === undefined || !sameLogin(githubUserIn(text), proven)) return false;
  if (!tokensAgreeIn(text, proven)) return false;
  return holdsCredential(overlay, proven);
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
