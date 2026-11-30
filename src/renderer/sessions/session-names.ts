import { promptText } from "../../shared/prompt-text.ts";

interface NamedSession {
  key: string;
  opened: number;
  title: string | null;
  workspace: { projectId: string; workspace: string };
}

export const agentName = "Claude Code";

const nameChars = 80;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const statusSymbol = /^[\u{b7}\u{2500}-\u{25ff}\u{2700}-\u{27bf}\u{2800}-\u{28ff}]\u{fe0f}?\s+/u;
const windowsPath = /(?:^|[\s"])[a-z]:[\\/]|\\\\/iu;

export function titleName(raw: string): string | null | undefined {
  const text = promptText(raw).trim();
  if (text === "" || windowsPath.test(text)) return undefined;
  const name = text.replace(statusSymbol, "").replace(/\s+/gu, " ").trim();
  if (name === "") return undefined;
  if (name === agentName) return null;
  const letters = Array.from(graphemes.segment(name), ({ segment }) => segment);
  return letters.length > nameChars ? `${letters.slice(0, nameChars - 1).join("")}…` : name;
}

export function sessionNames(sessions: readonly NamedSession[]): ReadonlyMap<string, string> {
  const names = new Map<string, string>();
  const taken = new Set<string>();
  const placeOf = ({ workspace }: NamedSession) => `${workspace.projectId}/${workspace.workspace}`;
  const ordered = [...sessions].sort((one, other) => one.opened - other.opened);
  const wanted = new Set(ordered.map((tab) => `${placeOf(tab)}/${tab.title ?? agentName}`));
  for (const session of ordered) {
    const place = placeOf(session);
    const base = session.title ?? agentName;
    let name = base;
    for (let count = 2; taken.has(`${place}/${name}`); count += 1) {
      const next = `${base} ${String(count)}`;
      if (!wanted.has(`${place}/${next}`)) name = next;
    }
    taken.add(`${place}/${name}`);
    names.set(session.key, name);
  }
  return names;
}
