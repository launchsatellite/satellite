import type { AgentId, BridgeRequest } from "../../shared/bridge-contract.ts";
import { agentNames } from "../../shared/agent-names.ts";
import { promptText } from "../../shared/prompt-text.ts";
import { visibleText } from "../../shared/visible-text.ts";

export type Program = BridgeRequest<"terminal.start">["program"];
interface NamedSession {
  key: string;
  program: Program;
  opened: number;
  title: string | null;
  workspace: { projectId: string; workspace: string };
}

export const agentChoices: readonly { agent: AgentId; label: string }[] = [
  { agent: "claude", label: agentNames.claude },
  { agent: "codex", label: `${agentNames.codex} (preview)` },
];
export const codexNote = "Codex is a preview here. It hasn't been tested with a real account.";
export const terminalName = "Terminal";

const nameChars = 80;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const statusSymbol =
  /^[\u{b7}\u{2500}-\u{25ff}\u{2700}-\u{27bf}\u{2800}-\u{28ff}]\u{fe0f}?(?:\s+|$)/u;
const windowsPath = /(?:^|[\s"])[a-z]:[\\/]|\\\\/iu;

function shortened(name: string): string | undefined {
  if (visibleText(name).length <= nameChars) return name;
  let kept = "";
  for (const { segment } of graphemes.segment(name)) {
    if (visibleText(kept + segment).length >= nameChars) break;
    kept += segment;
  }
  return kept === "" ? undefined : `${kept}…`;
}

export function titleName(raw: string, agent: AgentId = "claude"): string | null | undefined {
  const text = promptText(raw).trim();
  if (text === "" || windowsPath.test(text)) return undefined;
  const name = text.replace(statusSymbol, "").replace(/\s+/gu, " ").trim();
  if (name === "") return undefined;
  if (name === agentNames[agent]) return null;
  return shortened(name);
}

export function sessionNames(sessions: readonly NamedSession[]): ReadonlyMap<string, string> {
  const names = new Map<string, string>();
  const taken = new Set<string>();
  const placeOf = ({ workspace }: NamedSession) => `${workspace.projectId}/${workspace.workspace}`;
  const ordered = sessions
    .flatMap((tab) => (tab.program === "shell" ? [] : [{ ...tab, program: tab.program }]))
    .sort((one, other) => one.opened - other.opened);
  const wanted = new Set(
    ordered.map((tab) => `${placeOf(tab)}/${tab.title ?? agentNames[tab.program]}`),
  );
  for (const session of ordered) {
    const place = placeOf(session);
    const base = session.title ?? agentNames[session.program];
    let name = base;
    for (let count = 2; taken.has(`${place}/${name}`); count += 1) {
      const next = `${base} ${String(count)}`;
      if (!wanted.has(`${place}/${next}`)) name = next;
    }
    taken.add(`${place}/${name}`);
    names.set(session.key, name);
  }
  for (const { key, program } of sessions) {
    if (program === "shell") names.set(key, terminalName);
  }
  return names;
}
