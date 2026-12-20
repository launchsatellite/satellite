import type { AgentId } from "../../shared/bridge-contract.ts";
import { keyboardPlatform } from "../commands/shortcuts.ts";

export const newlineSequence = "\u001b\r";

export function isShiftEnter(event: KeyboardEvent): boolean {
  return (
    event.key === "Enter" && event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey
  );
}

export function opensLink(event: MouseEvent): boolean {
  if (matchMedia("(pointer: coarse)").matches) return true;
  return keyboardPlatform() === "mac" ? event.metaKey : event.ctrlKey;
}

export function imagePasteSequence(agent: AgentId): string {
  return agent === "claude" && navigator.userAgent.includes("Windows") ? "\u001bv" : "\u0016";
}
