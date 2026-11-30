import { WebglAddon } from "@xterm/addon-webgl";
import type { Terminal } from "@xterm/xterm";

export type TerminalRenderer = "webgl" | "dom";

export interface GpuRenderer {
  take: () => void;
  rest: () => void;
  wake: () => void;
  forget: () => void;
  end: () => void;
}

const restingLimit = 6;
const resting: (() => void)[] = [];
let refused = false;

function screenCanvases(terminal: Terminal): HTMLCanvasElement[] {
  return [...(terminal.element?.querySelectorAll<HTMLCanvasElement>(".xterm-screen canvas") ?? [])];
}

function letGo(canvases: HTMLCanvasElement[]): void {
  for (const canvas of canvases) {
    const context = canvas.getContext("webgl2");
    if (context !== null && !context.isContextLost()) {
      context.getExtension("WEBGL_lose_context")?.loseContext();
    }
    canvas.remove();
  }
}

function leaveResting(release: () => void): boolean {
  const at = resting.indexOf(release);
  if (at === -1) return false;
  resting.splice(at, 1);
  return true;
}

export function gpuRenderer(
  terminal: Terminal,
  drawnBy: (renderer: TerminalRenderer) => void,
): GpuRenderer {
  let addon: WebglAddon | undefined;
  let drawn: { dispose: () => void } | undefined;
  const conceal = () => {
    drawn?.dispose();
    drawn = undefined;
    terminal.element?.style.setProperty("opacity", "0");
  };
  const reveal = () => {
    drawn?.dispose();
    drawn = undefined;
    terminal.element?.style.removeProperty("opacity");
  };
  const release = () => {
    if (addon === undefined) return;
    const canvases = screenCanvases(terminal);
    addon.dispose();
    addon = undefined;
    letGo(canvases);
    drawnBy("dom");
  };
  const releaseHidden = () => {
    release();
    conceal();
  };
  const wake = () => {
    leaveResting(releaseHidden);
  };
  const forget = () => {
    if (leaveResting(releaseHidden)) releaseHidden();
  };
  const rest = () => {
    if (addon === undefined) return;
    wake();
    resting.push(releaseHidden);
    if (resting.length > restingLimit) resting.shift()?.();
  };
  const take = () => {
    wake();
    if (refused) reveal();
    else if (terminal.element?.style.opacity === "0") drawn ??= terminal.onRender(reveal);
    if (addon !== undefined || refused) return;
    const candidate = new WebglAddon();
    try {
      terminal.loadAddon(candidate);
    } catch {
      refused = true;
      reveal();
      candidate.dispose();
      letGo(screenCanvases(terminal));
      return;
    }
    addon = candidate;
    candidate.onContextLoss(() => {
      wake();
      if (terminal.element?.checkVisibility() === true) release();
      else releaseHidden();
    });
    drawnBy("webgl");
  };
  const end = () => {
    wake();
    const canvases = screenCanvases(terminal);
    addon = undefined;
    terminal.dispose();
    letGo(canvases);
  };
  drawnBy("dom");
  return { take, rest, wake, forget, end };
}
