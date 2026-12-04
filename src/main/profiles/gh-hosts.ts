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

export function githubUserIn(text: string): string | undefined {
  const lines = text
    .split(/\r?\n/u)
    .filter((line) => line.trim() !== "" && !line.trimStart().startsWith("#"));
  const start = lines.findIndex((line) => /^["']?github\.com["']?:\s*$/u.test(line));
  if (start === -1) return undefined;
  const block: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (indentOf(line) === 0) break;
    block.push(line);
  }
  const first = block[0];
  if (first === undefined) return undefined;
  const depth = indentOf(first);
  for (const line of block) {
    if (indentOf(line) !== depth) continue;
    const value = /^user:\s*(.*)$/u.exec(line.trim())?.[1]?.trim();
    if (value === undefined) continue;
    const login = value.replace(/^(["'])(.*)\1$/u, "$2");
    return ghLogin.test(login) ? login : undefined;
  }
  return undefined;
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
  if (proven === undefined || !sameLogin(await githubUser(folder), proven)) return false;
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
