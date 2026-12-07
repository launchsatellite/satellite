import type { SessionStatus } from "../../shared/bridge-contract.ts";

export type ReportedStatus = Exclude<SessionStatus, "stopped"> | "unseen";
export interface ReadReports {
  status: ReportedStatus | undefined;
  asked: boolean;
}

const opening = "\u001b]7501;";
export const supportReply = "\u001b]7501;?\u001b\\";
const escape = "\u001b";
const bell = "\u0007";
const reportChars = 4096;
const pairPattern = /^([a-z]{1,16})\s*=\s*([A-Za-z0-9_.,+/=-]*)$/;
const statuses: ReadonlyMap<string, ReportedStatus> = new Map([
  ["idle", "idle"],
  ["working", "working"],
  ["blocked", "needs-you"],
  ["done", "done"],
  ["error", "idle"],
  ["clear", "unseen"],
]);

function statusOf(body: string): ReportedStatus | undefined {
  const pairs = new Map<string, string>();
  for (const part of body.split(":")) {
    const [, key, value] = pairPattern.exec(part.trim()) ?? [];
    if (key !== undefined && value !== undefined) pairs.set(key, value);
    else if (/^\s*id\s*=/.test(part)) return undefined;
  }
  return pairs.has("id") ? undefined : statuses.get(pairs.get("state") ?? "");
}

function controlAt(text: string, from: number): number {
  for (let at = from; at < text.length; at += 1) if (text.charCodeAt(at) < 0x20) return at;
  return -1;
}

function cutOpening(text: string): string {
  const last = text.lastIndexOf(escape);
  const tail = last === -1 ? "" : text.slice(last);
  return opening.startsWith(tail) ? tail : "";
}

export function createReportReader(): (data: string) => ReadReports {
  let pending = "";
  return (data) => {
    const text = pending + data;
    pending = "";
    let newest: ReportedStatus | undefined;
    let asked = false;
    let from = 0;
    for (;;) {
      const start = text.indexOf(opening, from);
      if (start === -1) {
        pending = cutOpening(text.slice(from));
        return { status: newest, asked };
      }
      const body = start + opening.length;
      const end = controlAt(text, body);
      const isCut = end === -1 || (text[end] === escape && end === text.length - 1);
      if (isCut) {
        if (text.length - start < reportChars) pending = text.slice(start);
        else if (end !== -1) pending = escape;
        return { status: newest, asked };
      }
      const closes = text[end] === bell ? 1 : text.startsWith("\u001b\\", end) ? 2 : 0;
      if (closes > 0 && end + closes - start <= reportChars) {
        const content = text.slice(body, end);
        if (content.trim() === "?") asked = true;
        else newest = statusOf(content) ?? newest;
      }
      from = text[end] === escape && closes === 0 ? end : end + Math.max(closes, 1);
    }
  };
}
