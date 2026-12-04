import { open } from "node:fs/promises";
import { join } from "node:path";
import { ghLogin } from "../../shared/bridge-contract.ts";

const hostsLimit = 64 * 1024;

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

export function hasGithubUser(text: string): boolean {
  const lines = text
    .split(/\r?\n/u)
    .filter((line) => line.trim() !== "" && !line.trimStart().startsWith("#"));
  const start = lines.findIndex((line) => /^["']?github\.com["']?:\s*$/u.test(line));
  if (start === -1) return false;
  const block: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (indentOf(line) === 0) break;
    block.push(line);
  }
  const first = block[0];
  if (first === undefined) return false;
  const depth = indentOf(first);
  return block.some((line) => {
    if (indentOf(line) !== depth) return false;
    const value = /^user:\s*(.*)$/u.exec(line.trim())?.[1]?.trim();
    if (value === undefined) return false;
    return ghLogin.test(value.replace(/^(["'])(.*)\1$/u, "$2"));
  });
}

export async function ghSignedIn(folder: string): Promise<boolean> {
  const text = await readHosts(folder);
  return text !== undefined && hasGithubUser(text);
}
