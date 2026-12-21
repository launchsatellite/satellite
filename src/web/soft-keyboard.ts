import { useSyncExternalStore } from "react";

export interface SoftKeyboard {
  readonly top: number;
  readonly height: number;
  readonly isInTerminal: boolean;
}

const leastKeyboard = 120;
let shown: SoftKeyboard | null = null;

export function roomAbove(
  windowHeight: number,
  { height, scale, pageTop }: Pick<VisualViewport, "height" | "scale" | "pageTop">,
): Pick<SoftKeyboard, "top" | "height"> | null {
  const room = Math.round(height * scale);
  return windowHeight - room < leastKeyboard
    ? null
    : { top: Math.round(pageTop), height: Math.round(height) };
}

export function terminalInput(): HTMLElement | null {
  const focused = document.activeElement;
  return focused instanceof HTMLTextAreaElement && focused.closest(".xterm") !== null
    ? focused
    : null;
}

function read(): SoftKeyboard | null {
  const viewport = window.visualViewport;
  const isTouch = matchMedia("(pointer: coarse)").matches;
  const room = viewport === null || !isTouch ? null : roomAbove(window.innerHeight, viewport);
  const next = room && { ...room, isInTerminal: terminalInput() !== null };
  const isSame =
    next === shown ||
    (next?.top === shown?.top &&
      next?.height === shown?.height &&
      next?.isInTerminal === shown?.isInTerminal);
  if (!isSame) shown = next;
  return shown;
}

function subscribe(listener: () => void): () => void {
  const stop = new AbortController();
  const { signal } = stop;
  const look = () => {
    const before = shown;
    if (before !== null && read() === null) terminalInput()?.blur();
    listener();
  };
  const viewport = window.visualViewport;
  viewport?.addEventListener("resize", look, { signal });
  viewport?.addEventListener("scroll", look, { signal });
  window.addEventListener("resize", look, { signal });
  document.addEventListener("focusin", look, { signal });
  document.addEventListener("focusout", look, { signal });
  return () => {
    stop.abort();
  };
}

export function useSoftKeyboard(): SoftKeyboard | null {
  return useSyncExternalStore(subscribe, read);
}
