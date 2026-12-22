import { useEffect, useRef } from "react";
import { onThemeChange } from "./shown-theme.ts";

type Tile = readonly [fill: string | null, glyph: string, glyphAlpha: number, signal: boolean];

const cell = 16;
const plateMargin = 2;
const stepMs = 200;
const glyphs = "{}[]()<>/\\=+*-;:#$%&|01ABCDEF";
const voidInk = "#08080A";

interface Colours {
  bg: string;
  fg: string;
  line: string;
  ctl: string;
  accent: string;
  lilac: string;
  volt: string;
  signal: string;
}

function hash(i: number, j: number): number {
  let h = Math.imul(i, 374761393) + Math.imul(j, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function pick(colours: Colours, n: number): Tile {
  if (n < 0.52) return [null, colours.line, 1, false];
  if (n < 0.74) return [colours.fg, colours.bg, 0.45, false];
  if (n < 0.86) return [colours.accent, colours.fg, 0.45, false];
  if (n < 0.92) return [colours.ctl, colours.fg, 0.45, false];
  if (n < 0.96) return [colours.lilac, colours.accent, 1, false];
  if (n < 0.99) return [colours.volt, voidInk, 1, false];
  return [colours.signal, voidInk, 1, true];
}

function createField(colours: Colours): (i: number, j: number, step: number) => Tile {
  let signalBlock: string | undefined;
  return (i, j, step) => {
    const bi = i >> 1;
    const bj = j >> 1;
    const live = hash(bj, bi) < 0.12;
    const tile = pick(
      colours,
      hash(bi, bj + (live ? Math.floor(step * 0.12 + hash(bi, bj) * 9) : 0)),
    );
    if (!tile[3]) return tile;
    const block = `${String(bi)},${String(bj)}`;
    signalBlock ??= block;
    return signalBlock === block ? tile : pick(colours, 0.8);
  };
}

function coloursNow(): Colours {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string) => style.getPropertyValue(`--${name}`).trim();
  return {
    bg: read("bg"),
    fg: read("fg"),
    line: read("line"),
    ctl: read("ctl"),
    accent: read("accent"),
    lilac: read("lilac"),
    volt: read("volt"),
    signal: read("signal"),
  };
}

interface Plate {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Scene {
  width: number;
  height: number;
  colours: Colours;
  plates: readonly Plate[];
}

const evenDown = (n: number) => 2 * Math.floor(n / 2);
const evenUp = (n: number) => 2 * Math.ceil(n / 2);

function measure(canvas: HTMLCanvasElement, host: HTMLElement): Scene | undefined {
  const origin = canvas.getBoundingClientRect();
  const width = Math.round(origin.width);
  const height = Math.round(origin.height);
  if (width === 0 || height === 0) return undefined;
  const ratio = window.devicePixelRatio || 1;
  const pixelWidth = Math.round(width * ratio);
  const pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  canvas.getContext("2d")?.setTransform(ratio, 0, 0, ratio, 0, 0);
  const plates = [...host.querySelectorAll<HTMLElement>("[data-plate]")].map((plate) => {
    const box = plate.getBoundingClientRect();
    return {
      left: evenDown(Math.floor((box.left - origin.left) / cell) - plateMargin),
      top: evenDown(Math.floor((box.top - origin.top) / cell) - plateMargin),
      right: evenUp(Math.ceil((box.right - origin.left) / cell) + plateMargin),
      bottom: evenUp(Math.ceil((box.bottom - origin.top) / cell) + plateMargin),
    };
  });
  return { width, height, colours: coloursNow(), plates };
}

function paint(canvas: HTMLCanvasElement, scene: Scene, step: number): void {
  const context = canvas.getContext("2d");
  if (context === null) return;
  const { width, height, colours, plates } = scene;
  const tileAt = createField(colours);
  context.fillStyle = colours.bg;
  context.fillRect(0, 0, width, height);
  context.font = `500 ${String(Math.round(cell * 0.6))}px "Geist Mono Variable", ui-monospace, monospace`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  const columns = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < columns; i += 1) {
      if (plates.some((p) => i >= p.left && i < p.right && j >= p.top && j < p.bottom)) continue;
      const [fill, glyph, alpha] = tileAt(i, j, step);
      if (fill !== null) {
        context.fillStyle = fill;
        context.fillRect(i * cell, j * cell, cell, cell);
      }
      context.globalAlpha = alpha;
      context.fillStyle = glyph;
      context.fillText(
        glyphs[Math.floor(hash(i, j) * glyphs.length)] ?? "0",
        (i + 0.5) * cell,
        (j + 0.5) * cell + 1,
      );
      context.globalAlpha = 1;
    }
  }
}

export function Mosaic({ covered }: { covered: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    let step = 0;
    let timer: number | undefined;
    let scene: Scene | undefined;
    let density: MediaQueryList | undefined;
    const render = () => {
      if (scene !== undefined) paint(canvas, scene, step);
    };
    const remeasure = () => {
      scene = measure(canvas, host);
      render();
    };
    const resize = new ResizeObserver(remeasure);
    const watchPlates = () => {
      resize.disconnect();
      resize.observe(host);
      for (const plate of host.querySelectorAll("[data-plate]")) resize.observe(plate);
      remeasure();
    };
    const watchDensity = () => {
      density?.removeEventListener("change", watchDensity);
      density = matchMedia(`(resolution: ${String(window.devicePixelRatio)}dppx)`);
      density.addEventListener("change", watchDensity);
      remeasure();
    };
    const schedule = () => {
      window.clearInterval(timer);
      timer = undefined;
      if (covered || still.matches || document.hidden) return;
      timer = window.setInterval(() => {
        step += 1;
        render();
      }, stepMs);
    };
    const contents = new MutationObserver(watchPlates);
    contents.observe(host, { childList: true, subtree: true });
    const themes = new MutationObserver(remeasure);
    themes.observe(document.documentElement, { attributes: true });
    host.addEventListener("scroll", remeasure, { capture: true, passive: true });
    const stopTheme = onThemeChange(remeasure);
    still.addEventListener("change", schedule);
    document.addEventListener("visibilitychange", schedule);
    void document.fonts.ready.then(remeasure);
    watchPlates();
    watchDensity();
    schedule();
    return () => {
      window.clearInterval(timer);
      resize.disconnect();
      contents.disconnect();
      themes.disconnect();
      density?.removeEventListener("change", watchDensity);
      host.removeEventListener("scroll", remeasure, { capture: true });
      stopTheme();
      still.removeEventListener("change", schedule);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [covered]);

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      data-testid="mosaic"
      className="pointer-events-none absolute inset-0 -z-10 size-full"
    />
  );
}
