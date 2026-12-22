import type { Terminal } from "@xterm/xterm";
import type { AgentId } from "../../shared/bridge-contract.ts";
import { keyboardPlatform, matchesShortcut } from "../commands/shortcuts.ts";

export const newlineSequence = "\u001b\r";

export function isShiftEnter(event: KeyboardEvent): boolean {
  return (
    event.key === "Enter" && event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey
  );
}

export function tookCopy(event: KeyboardEvent, terminal: Terminal): boolean {
  const platform = keyboardPlatform();
  if (platform === "mac" || !matchesShortcut(event, { key: "c" }, platform)) return false;
  if (!terminal.hasSelection()) return false;
  if (event.type !== "keydown") return true;
  event.preventDefault();
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- the page has no clipboard permission, and this fires xterm.js's own copy
  if (!event.repeat) document.execCommand("copy");
  return true;
}

let opensOnPlainClick = (): boolean => false;

export function openLinksOnPlainClick(when: () => boolean): void {
  opensOnPlainClick = when;
}

export function opensLink(event: MouseEvent): boolean {
  if (opensOnPlainClick()) return true;
  return keyboardPlatform() === "mac" ? event.metaKey : event.ctrlKey;
}

export function imagePasteSequence(agent: AgentId): string {
  return agent === "claude" && navigator.userAgent.includes("Windows") ? "\u001bv" : "\u0016";
}
