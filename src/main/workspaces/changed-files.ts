import { gitReadMs, readGit, runGit } from "./git-command.ts";
import { ownWorktreeEntries } from "./own-worktrees.ts";
import type { WorktreeList } from "./worktree-list.ts";

export interface StatusEntry {
  code: string;
  path: string;
}

const statusArgs = [
  "status",
  "--porcelain=v1",
  "-z",
  "--untracked-files=all",
  "--ignore-submodules=all",
  "--no-renames",
];

export function parseStatus(stdout: string): StatusEntry[] {
  const entries: StatusEntry[] = [];
  const fields = stdout.split("\0");
  for (let index = 0; index < fields.length; index += 1) {
    const field = fields[index] ?? "";
    if (field.length < 4 || field[2] !== " ") continue;
    const code = field.slice(0, 2);
    entries.push({ code, path: field.slice(3) });
    if (/[RC]/.test(code)) index += 1;
  }
  return entries;
}

export async function readStatus(
  folder: string,
): Promise<{ entries: StatusEntry[]; raw: string } | undefined> {
  const run = await runGit(folder, statusArgs, gitReadMs, undefined, { filtersOf: folder });
  if (run?.exitCode !== 0) return undefined;
  return { entries: parseStatus(run.stdout), raw: run.stdout };
}

type StatusRead = Awaited<ReturnType<typeof readStatus>>;
type PacedStatus = (NonNullable<StatusRead> & { startedAt: number | null }) | undefined;
interface PacedRead {
  answer: PacedStatus;
  at: number;
  cost: number;
}

const changedCap = 1_000_000;
const pacedLimit = 4400;
const paced = new Map<string, PacedRead>();

function remember(folder: string, read: PacedRead): void {
  paced.delete(folder);
  paced.set(folder, read);
  const oldest = paced.keys().next().value;
  if (paced.size > pacedLimit && oldest !== undefined) paced.delete(oldest);
}

export async function pacedStatus(folder: string): Promise<PacedStatus> {
  const last = paced.get(folder);
  if (last !== undefined && performance.now() - last.at < Math.max(2000, 4 * last.cost)) {
    return last.answer;
  }
  const started = performance.now();
  const run = await readGit(folder, statusArgs, gitReadMs, undefined, { filtersOf: folder });
  const now = performance.now();
  const ran = { at: now, cost: now - started };
  if (run === "time" || run === "stuck") {
    const kept = last?.answer === undefined ? undefined : { ...last.answer, startedAt: null };
    remember(folder, { answer: kept, ...ran });
    return kept;
  }
  const answer =
    typeof run === "object" && run.exitCode === 0
      ? { entries: parseStatus(run.stdout), raw: run.stdout, startedAt: started }
      : undefined;
  remember(folder, { answer, ...ran });
  return answer;
}

export async function changedCount(
  folder: string,
  status: StatusRead,
  listed: WorktreeList | undefined,
): Promise<number | null> {
  if (status === undefined) return null;
  const { entries } = status;
  const untracked = entries.filter(({ code }) => code === "??").map(({ path }) => path);
  const own = await ownWorktreeEntries(folder, untracked, listed);
  return Math.min(entries.length - own.size, changedCap);
}
