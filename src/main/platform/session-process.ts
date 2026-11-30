import { errorCode } from "./file-system.ts";
import { type ProcessEntry, readProcessTable } from "./process-table.ts";
import { endSubtree } from "./process-tree.ts";

export interface LostProcess {
  readonly pid: number;
  readonly host: number;
  readonly before: number | null;
  readonly after: number | null;
  readonly lost: number;
  readonly timer: number;
}

export interface Hold extends LostProcess {
  readonly launch: string;
  readonly sessionId: string;
  readonly folder: string;
}

interface Checks {
  gone: (pid: number) => boolean;
  read: () => Promise<ProcessEntry[]>;
  end: (target: ProcessEntry, allowed: () => boolean) => Promise<void>;
  now: () => number;
  steady: () => number;
  platform: NodeJS.Platform;
}

const roundingMs = 2000;
const clockDriftMs = 500;
const latestEndMs = 30_000;

export function steadyMs(): number {
  return Number(process.hrtime.bigint() / 1_000_000n);
}

export function isGone(
  pid: number,
  ask: (pid: number, signal: 0) => unknown = (id, signal) => process.kill(id, signal),
): boolean {
  if (pid <= 0) return false;
  try {
    ask(pid, 0);
    return false;
  } catch (error) {
    return errorCode(error) === "ESRCH";
  }
}

function clockHolds({ lost, timer }: LostProcess, { now, steady }: Checks): boolean {
  const passed = steady() - timer;
  return passed >= 0 && passed <= latestEndMs && Math.abs(now() - lost - passed) <= clockDriftMs;
}

function isLaunched(hold: LostProcess, entry: ProcessEntry, platform: NodeJS.Platform): boolean {
  const { pid, host, before, after, lost } = hold;
  if (pid <= 1 || before === null || after === null || entry.started === null) return false;
  if (lost - after <= roundingMs) return false;
  if (entry.started < before - roundingMs || entry.started > after) return false;
  return platform === "win32" ? host > 0 && entry.parent === host : entry.group === pid;
}

export async function endHeld(hold: LostProcess, checks: Partial<Checks> = {}): Promise<boolean> {
  const used: Checks = {
    gone: isGone,
    read: readProcessTable,
    end: (target, allowed) => endSubtree(target, undefined, undefined, allowed),
    now: Date.now,
    steady: steadyMs,
    platform: process.platform,
    ...checks,
  };
  if (used.gone(hold.pid)) return true;
  const entry = (await used.read()).find(({ pid }) => pid === hold.pid);
  if (entry !== undefined && isLaunched(hold, entry, used.platform) && clockHolds(hold, used)) {
    await used.end(entry, () => clockHolds(hold, used)).catch(() => undefined);
  }
  return used.gone(hold.pid);
}
