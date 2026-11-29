import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import {
  type ProcessEntry,
  psTimeoutMs,
  readProcessTable,
  sameProcess,
  subtreeOf,
  windowsPowerShell,
  windowsReadTimeoutMs,
  windowsStartOf,
} from "./process-table.ts";

const windowsStopTimeoutMs = 5000;
export const forceKillGraceMs = 2000;
export const treeKillBoundMs =
  process.platform === "win32"
    ? windowsReadTimeoutMs + windowsStopTimeoutMs + forceKillGraceMs
    : forceKillGraceMs + 2 * psTimeoutMs;
export const ptyConnectBoundMs = process.platform === "win32" ? 5500 : 0;
export const subtreeStopBoundMs = forceKillGraceMs + 4 * psTimeoutMs;
const termCheckMs = 300;
const killCheckMs = 200;
const windowsStopChunk = 200;
const windowsStopVariable = "SATELLITE_STOP";
const windowsStopScript = `$ErrorActionPreference='Continue';$held=@{};foreach($pair in $env:${windowsStopVariable}.Split(',')){$id,$start=$pair.Split(':');try{$p=[Diagnostics.Process]::GetProcessById([int]$id);$null=$p.Handle;$held[[int64]$id]=@($p,[int64]$start)}catch{}};if($held.Count -gt 0){foreach($c in @(Get-CimInstance -ClassName Win32_Process -Property ProcessId,CreationDate)){$h=$held[[int64]$c.ProcessId];if($h -and $c.CreationDate -and ${windowsStartOf("$c")} -eq $h[1]){try{$h[0].Kill()}catch{}}}}`;

export class StopRefused extends Error {}
export class StopNotConfirmed extends Error {}

export interface Delivery {
  readonly ready: boolean;
  readonly starts: ReadonlyMap<number, string>;
  send: (name: "SIGTERM" | "SIGKILL") => Promise<void>;
}
export type Prepare = (members: readonly ProcessEntry[], earlier?: Delivery) => Promise<Delivery>;

async function readOrFail(
  read: () => Promise<ProcessEntry[]>,
  failure: new (message: string) => Error,
): Promise<ProcessEntry[]> {
  const table = await read();
  if (table.length === 0) throw new failure("the process table could not be read");
  return table;
}

function signal(pid: number, name: NodeJS.Signals): void {
  try {
    process.kill(pid, name);
  } catch {
    return;
  }
}

function withDescendants(
  roots: readonly ProcessEntry[],
  entries: readonly ProcessEntry[],
): ProcessEntry[] {
  const children = new Map<number, ProcessEntry[]>();
  for (const entry of entries) {
    const siblings = children.get(entry.parent);
    if (siblings === undefined) children.set(entry.parent, [entry]);
    else siblings.push(entry);
  }
  const found = [...roots];
  const seen = new Set(found.map((entry) => entry.pid));
  for (const current of found) {
    for (const child of children.get(current.pid) ?? []) {
      if (seen.has(child.pid)) continue;
      seen.add(child.pid);
      found.push(child);
    }
  }
  return found;
}

function isKnown(known: readonly ProcessEntry[], entry: ProcessEntry): boolean {
  return known.some((candidate) => sameProcess(candidate, entry));
}

function survivors(
  known: readonly ProcessEntry[],
  entries: readonly ProcessEntry[],
): ProcessEntry[] {
  return withDescendants(
    entries.filter((entry) => isKnown(known, entry)),
    entries,
  );
}

export async function endWindowsTree(
  pid: number,
  read: () => Promise<ProcessEntry[]> = readProcessTable,
  prepare: Prepare = prepareWindows,
): Promise<void> {
  const table = await read();
  const root = table.find((entry) => entry.pid === pid);
  if (root === undefined) return;
  await (await prepare(subtreeOf(root, table).filter(mayBeSignalled))).send("SIGKILL");
}

export interface OwnChild {
  readonly pid?: number | undefined;
  readonly exitCode: number | null;
  readonly signalCode: NodeJS.Signals | null;
  kill: () => boolean;
}

export async function endWindowsChild(
  child: OwnChild,
  endTree: (pid: number) => Promise<void> = endWindowsTree,
): Promise<void> {
  const running = () => child.exitCode === null && child.signalCode === null;
  if (child.pid === undefined || !running()) return;
  await endTree(child.pid).catch(() => undefined);
  if (running()) child.kill();
}

export async function endUnixTree(
  root: number,
  exited: Promise<void>,
  graceMs: number,
  rootGone = false,
): Promise<void> {
  const deadline = Date.now() + graceMs;
  const entries = await readProcessTable();
  const tree = withDescendants(
    entries.filter((entry) => (entry.pid === root && !rootGone) || entry.group === root),
    entries,
  );
  if (entries.length === 0 || tree.some((entry) => entry.group === root)) signal(-root, "SIGHUP");
  if (entries.length === 0 && !rootGone) signal(root, "SIGHUP");
  for (const entry of tree) signal(entry.pid, "SIGHUP");
  const ended = await Promise.race([
    exited.then(() => true),
    delay(Math.max(0, deadline - Date.now()), false),
  ]);
  if (entries.length === 0) {
    if (!ended) signal(-root, "SIGKILL");
    return;
  }
  if (survivors(tree, await readProcessTable()).length === 0) return;
  await delay(Math.max(0, deadline - Date.now()));
  for (const entry of survivors(tree, await readProcessTable())) signal(entry.pid, "SIGKILL");
}

function mayBeSignalled(entry: ProcessEntry): boolean {
  return entry.pid > 1 && entry.pid !== process.pid;
}

async function freshSubtree(
  target: ProcessEntry,
  read: () => Promise<ProcessEntry[]>,
): Promise<ProcessEntry[]> {
  const table = await readOrFail(read, StopRefused);
  const found = table.find((entry) => sameProcess(entry, target));
  return found === undefined ? [] : subtreeOf(found, table).filter(mayBeSignalled);
}

function subtreeSurvivors(
  known: readonly ProcessEntry[],
  table: readonly ProcessEntry[],
): ProcessEntry[] {
  const found = new Map<number, ProcessEntry>();
  for (const entry of table.filter((candidate) => isKnown(known, candidate))) {
    for (const member of subtreeOf(entry, table)) found.set(member.pid, member);
  }
  return [...found.values()].filter((entry) => mayBeSignalled(entry) && !entry.defunct);
}

export function parseStartTicks(stat: string): string | null {
  const close = stat.lastIndexOf(")");
  if (close < 0) return null;
  const ticks = stat.slice(close + 2).split(" ")[19];
  return ticks !== undefined && /^\d+$/.test(ticks) ? ticks : null;
}

async function readStartTicks(pid: number): Promise<string | null> {
  try {
    return parseStartTicks(await readFile(`/proc/${String(pid)}/stat`, "utf8"));
  } catch {
    return null;
  }
}

export async function prepareLinux(
  members: readonly ProcessEntry[],
  startTicks: (pid: number) => Promise<string | null> = readStartTicks,
  earlier?: Delivery,
): Promise<Delivery> {
  const recorded = new Map<number, string>();
  for (const member of members) {
    const ticks =
      earlier === undefined
        ? await startTicks(member.pid)
        : (earlier.starts.get(member.pid) ?? null);
    if (ticks !== null) recorded.set(member.pid, ticks);
  }
  return {
    ready: recorded.size > 0,
    starts: recorded,
    send: async (name) => {
      for (const member of members) {
        const expected = recorded.get(member.pid);
        if (expected !== undefined && (await startTicks(member.pid)) === expected) {
          signal(member.pid, name);
        }
      }
    },
  };
}

function prepareUnix(members: readonly ProcessEntry[]): Promise<Delivery> {
  return Promise.resolve({
    ready: true,
    starts: new Map(),
    send: (name) => {
      for (const member of members) signal(member.pid, name);
      return Promise.resolve();
    },
  });
}

export function windowsStopChunks(members: readonly ProcessEntry[]): string[] {
  const pairs = members.flatMap((member) =>
    Number.isSafeInteger(member.pid) &&
    member.pid > 0 &&
    member.started !== null &&
    Number.isSafeInteger(member.started)
      ? [`${String(member.pid)}:${String(member.started)}`]
      : [],
  );
  const chunks: string[] = [];
  for (let index = 0; index < pairs.length; index += windowsStopChunk) {
    chunks.push(pairs.slice(index, index + windowsStopChunk).join(","));
  }
  return chunks;
}

function runWindowsStop(pairs: string): Promise<void> {
  return new Promise((resolve) => {
    execFile(
      windowsPowerShell(),
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", windowsStopScript],
      {
        env: { ...process.env, [windowsStopVariable]: pairs },
        windowsHide: true,
        timeout: windowsStopTimeoutMs,
      },
      () => {
        resolve();
      },
    );
  });
}

function prepareWindows(members: readonly ProcessEntry[]): Promise<Delivery> {
  return Promise.resolve({
    ready: true,
    starts: new Map(),
    send: async () => {
      for (const chunk of windowsStopChunks(members)) await runWindowsStop(chunk);
    },
  });
}

function platformPrepare(): Prepare {
  if (process.platform === "win32") return prepareWindows;
  return process.platform === "linux"
    ? (members, earlier) => prepareLinux(members, readStartTicks, earlier)
    : prepareUnix;
}

export async function endSubtree(
  target: ProcessEntry,
  read: () => Promise<ProcessEntry[]> = readProcessTable,
  prepare: Prepare = platformPrepare(),
  allowed: () => boolean = () => true,
): Promise<void> {
  const subtree = await freshSubtree(target, read);
  if (subtree.length === 0) return;
  const deadline = Date.now() + forceKillGraceMs;
  const first = await prepare(subtree);
  if (!first.ready) throw new StopRefused("the identity of the process could not be read");
  if (!allowed()) throw new StopRefused("the process may no longer be stopped");
  await first.send("SIGTERM");
  await delay(termCheckMs);
  const afterTerm = subtreeSurvivors(subtree, await readOrFail(read, StopNotConfirmed));
  if (afterTerm.length === 0) return;
  await delay(Math.max(0, deadline - Date.now()));
  const left = subtreeSurvivors(subtree, await readOrFail(read, StopNotConfirmed));
  if (left.length === 0) return;
  const force = await prepare(left, first);
  if (!allowed()) throw new StopNotConfirmed("the process may no longer be stopped");
  await force.send("SIGKILL");
  await delay(killCheckMs);
  if (subtreeSurvivors(subtree, await readOrFail(read, StopNotConfirmed)).length > 0) {
    throw new StopNotConfirmed("the process is still running");
  }
}
