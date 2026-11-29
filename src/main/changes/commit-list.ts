import { changesLimits, type ChangesList } from "../../shared/bridge-contract.ts";
import { cutText } from "../pull-request/cut-text.ts";
import { gitReadMs, runGit, storedObjects } from "../workspaces/git-command.ts";
import { isObjectName } from "./file-sides.ts";

export type CommitList = NonNullable<ChangesList["commits"]>;

const recentCommits = 10;
const shortOidLength = 7;
const cachedCommits = 32;
const commitLine = /^commit ([0-9a-f]{40}|[0-9a-f]{64})$/;
const subjectMark = ">";
const known = new Map<string, CommitList>();

export function parseCommits(stdout: string, limit: number): Omit<CommitList, "recent"> | null {
  if (stdout === "") return { entries: [], more: false };
  if (!stdout.endsWith("\n")) return null;
  const lines = stdout.slice(0, -1).split("\n");
  if (lines.length % 2 !== 0) return null;
  const entries: CommitList["entries"] = [];
  for (let index = 0; index < lines.length; index += 2) {
    const oid = commitLine.exec(lines[index] ?? "")?.[1];
    const subject = lines[index + 1];
    if (oid === undefined || subject?.startsWith(subjectMark) !== true) return null;
    entries.push({
      oid: oid.slice(0, shortOidLength),
      subject: cutText(subject.slice(subjectMark.length), changesLimits.subjectChars).text,
    });
  }
  return { entries: entries.slice(0, limit), more: entries.length > limit };
}

export async function readCommits(
  folder: string,
  head: string,
  fork: string | null,
  signal?: AbortSignal,
): Promise<CommitList | null> {
  if (!(await isObjectName(folder, head, signal))) return null;
  if (fork !== null && !(await isObjectName(folder, fork, signal))) return null;
  const key = `${folder}\0${head}\0${fork ?? ""}`;
  const held = known.get(key);
  if (held !== undefined) return held;
  const limit = fork === null ? recentCommits : changesLimits.commits;
  const run = await runGit(
    folder,
    [
      "rev-list",
      `--max-count=${String(limit + 1)}`,
      "--encoding=UTF-8",
      `--format=tformat:${subjectMark}%s`,
      head,
      ...(fork === null ? [] : [`^${fork}`]),
      "--",
    ],
    gitReadMs,
    signal,
    { gitVariables: storedObjects },
  );
  const parsed = run?.exitCode === 0 ? parseCommits(run.stdout, limit) : null;
  if (parsed === null) return null;
  const list = structuredClone({ ...parsed, recent: fork === null });
  known.set(key, list);
  const oldest = known.keys().next().value;
  if (known.size > cachedCommits && oldest !== undefined) known.delete(oldest);
  return list;
}
