import { editor } from "monaco-editor/editor/editor.api";
import type { RefObject } from "react";
import type { RevealLines } from "./read-only-editor.tsx";
import { readOnlyOptions } from "./read-only-options.ts";

export interface EditorFlow {
  scroller: RefObject<HTMLElement | null>;
  body: RefObject<HTMLElement | null>;
  header: number;
  onHeight: (height: number) => void;
  onBring: () => void;
}

export interface JoinedFlow {
  measure: () => void;
  bring: RevealLines;
  focus: (side: editor.ICodeEditor) => void;
  keepLine: (change: () => void) => void;
  stop: () => void;
}

export const flowOptions = {
  scrollbar: { ...readOnlyOptions.scrollbar, vertical: "hidden", verticalScrollbarSize: 0 },
} satisfies editor.IEditorOptions;

export function joinFlow(
  { scroller, body, header, onHeight, onBring }: EditorFlow,
  host: HTMLElement,
  sides: readonly editor.ICodeEditor[],
  main: editor.ICodeEditor,
  measured: () => boolean,
): JoinedFlow {
  const outer = scroller.current;
  const block = body.current;
  const above = () => host.offsetTop - (host.parentElement?.offsetTop ?? 0);
  const measure = () => {
    if (!measured()) return;
    onHeight(above() + Math.max(...sides.map((side) => side.getContentHeight())));
  };
  let isPressed = false;
  const press = () => {
    isPressed = true;
  };
  const release = () => {
    isPressed = false;
  };
  const passed = () => {
    if (block === null) return 0;
    const top = host.getBoundingClientRect().top - block.getBoundingClientRect().top - above();
    return Math.max(0, Math.round(top));
  };
  const follow = () => {
    if (host.clientHeight === 0) return;
    const top = passed();
    if (main.getScrollTop() !== top) main.setScrollTop(top);
  };
  const show = (side: editor.ICodeEditor, first: number, last: number, centred: boolean) => {
    onBring();
    queueMicrotask(() => {
      if (outer === null || block === null || side.getModel() === null) return;
      const view = outer.getBoundingClientRect();
      const start = block.getBoundingClientRect().top + above();
      const top = start + side.getTopForLineNumber(first);
      const line = side.getOption(editor.EditorOption.lineHeight);
      const bottom = start + side.getTopForLineNumber(last) + line;
      const from = view.top + header;
      if (top >= from && bottom <= view.bottom) return;
      const spare = view.bottom - from - (bottom - top);
      if (centred) outer.scrollTop += top - from - Math.max(0, spare / 2);
      else outer.scrollTop += top < from ? top - from : bottom - view.bottom;
      outer.dispatchEvent(new Event("scroll"));
    });
  };
  const focus = (side: editor.ICodeEditor) => {
    const top = outer?.scrollTop ?? 0;
    side.focus();
    if (outer !== null) outer.scrollTop = top;
  };
  const keepLine = (change: () => void) => {
    if (outer === null || block === null) {
      change();
      return;
    }
    const blockTop = () => block.getBoundingClientRect().top - outer.getBoundingClientRect().top;
    const lineTop = (line: number) => blockTop() + above() + main.getTopForLineNumber(line);
    const end = () => blockTop() + above() + main.getContentHeight();
    const isUnderHeader = blockTop() < header && end() > header;
    const height = main.getOption(editor.EditorOption.lineHeight);
    const line = main
      .getVisibleRanges()
      .flatMap(({ startLineNumber: first, endLineNumber: last }) =>
        Array.from({ length: last - first + 1 }, (_, index) => first + index),
      )
      .find((visible) => lineTop(visible) + height > header);
    const place = () => (line === undefined ? end() : lineTop(line));
    const before = place();
    change();
    if (!isUnderHeader) return;
    const settle = () => {
      if (main.getModel() === null) return;
      outer.scrollTop += place() - before;
      outer.dispatchEvent(new Event("scroll"));
    };
    if (place() < before) settle();
    queueMicrotask(settle);
  };
  const wheel = (event: WheelEvent) => {
    if (!event.shiftKey && Math.abs(event.deltaY) >= Math.abs(event.deltaX)) {
      event.stopPropagation();
    }
  };
  const touch = (event: TouchEvent) => {
    event.stopPropagation();
  };
  const early = { capture: true, passive: true };
  outer?.addEventListener("scroll", follow, { passive: true });
  host.addEventListener("pointerdown", press, early);
  window.addEventListener("pointerup", release, early);
  window.addEventListener("pointercancel", release, early);
  host.addEventListener("wheel", wheel, early);
  host.addEventListener("touchstart", touch, early);
  const listening = [
    ...sides.map((side) => side.onDidContentSizeChange(measure)),
    ...sides.map((side) =>
      side.onDidChangeCursorSelection(({ source, selection }) => {
        const dragged = source === "mouse" && !selection.isEmpty();
        if (source !== "keyboard" && !dragged) return;
        const line = selection.positionLineNumber;
        show(side, line, line, false);
      }),
    ),
    main.onDidLayoutChange(() => {
      measure();
      follow();
    }),
    main.onDidScrollChange(({ scrollTopChanged }) => {
      if (!scrollTopChanged) return;
      if (isPressed && outer !== null) outer.scrollTop += main.getScrollTop() - passed();
      follow();
    }),
  ];
  return {
    measure,
    bring: (side, first, last) => {
      show(side, first, last, true);
    },
    focus,
    keepLine,
    stop: () => {
      outer?.removeEventListener("scroll", follow);
      host.removeEventListener("pointerdown", press, early);
      window.removeEventListener("pointerup", release, early);
      window.removeEventListener("pointercancel", release, early);
      host.removeEventListener("wheel", wheel, early);
      host.removeEventListener("touchstart", touch, early);
      for (const listener of listening) listener.dispose();
    },
  };
}
