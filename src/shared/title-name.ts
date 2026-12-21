import { agentNames } from "./agent-names.ts";
import type { AgentId } from "./bridge-contract.ts";
import { promptText } from "./prompt-text.ts";
import { visibleText } from "./visible-text.ts";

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
