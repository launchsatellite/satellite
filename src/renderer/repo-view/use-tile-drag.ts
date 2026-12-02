import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import type { Point } from "./board-layout.ts";

const threshold = 4;

export interface TileDrag {
  key: string;
  point: Point;
}

function noSelection(event: Event) {
  event.preventDefault();
}

function swallowClick() {
  const stop = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("click", stop, { capture: true, once: true });
  setTimeout(() => {
    window.removeEventListener("click", stop, { capture: true });
  }, 0);
}

export function useTileDrag(
  stage: HTMLElement | null,
  offset: number,
  onDrop: (key: string, point: Point) => void,
): { drag: TileDrag | null; start: (key: string) => (event: PointerEvent<HTMLElement>) => void } {
  const [drag, setDrag] = useState<TileDrag | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const dropTo = useRef(onDrop);
  useEffect(() => {
    dropTo.current = onDrop;
  }, [onDrop]);
  useEffect(
    () => () => {
      stop.current?.();
    },
    [],
  );
  const start = useCallback(
    (key: string) => (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0 || stage === null) return;
      const control = event.target instanceof Element ? event.target.closest("button") : null;
      if (control !== null && control !== event.currentTarget) return;
      stop.current?.();
      const from = { x: event.clientX, y: event.clientY };
      let moving = false;
      let cancelled = false;
      const at = (moved: MouseEvent): Point => {
        const box = stage.getBoundingClientRect();
        return { x: moved.clientX - box.left - offset, y: moved.clientY - box.top - offset };
      };
      const move = (moved: globalThis.PointerEvent) => {
        if (cancelled) return;
        if (!moving && Math.hypot(moved.clientX - from.x, moved.clientY - from.y) < threshold) {
          return;
        }
        if (!moving) window.getSelection()?.removeAllRanges();
        moving = true;
        setDrag({ key, point: at(moved) });
      };
      const up = (lifted: globalThis.PointerEvent) => {
        end();
        if (!moving) return;
        swallowClick();
        if (!cancelled) dropTo.current(key, at(lifted));
      };
      const escape = (pressed: KeyboardEvent) => {
        if (pressed.key !== "Escape") return;
        if (!moving) {
          end();
          return;
        }
        pressed.preventDefault();
        pressed.stopPropagation();
        cancelled = true;
        setDrag(null);
      };
      const end = () => {
        window.removeEventListener("pointermove", move, true);
        window.removeEventListener("pointerup", up, true);
        window.removeEventListener("pointercancel", end, true);
        window.removeEventListener("keydown", escape, true);
        window.removeEventListener("blur", end);
        document.removeEventListener("selectstart", noSelection, true);
        stop.current = null;
        setDrag(null);
      };
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", up, true);
      window.addEventListener("pointercancel", end, true);
      window.addEventListener("keydown", escape, true);
      window.addEventListener("blur", end);
      document.addEventListener("selectstart", noSelection, true);
      stop.current = end;
    },
    [stage, offset],
  );
  return { drag, start };
}
