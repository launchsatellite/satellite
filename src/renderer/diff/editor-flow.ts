import { editor } from "monaco-editor/editor/editor.api";
import type { RefObject } from "react";
import type { RevealLines } from "./read-only-editor.tsx";
import { readOnlyOptions } from "./read-only-options.ts";

export interface EditorFlow {
  scroller: RefObject<HTMLElement | null>;
  body: RefObject<HTMLElement | null>;
  header: number;
  onHeight: (height: number) => void;
}

export interface JoinedFlow {
  measure: () => void;
  bring: RevealLines;
  stop: () => void;
}

export const flowOptions = {
  scrollbar: { ...readOnlyOptions.scrollbar, vertical: "hidden", verticalScrollbarSize: 0 },
} satisfies editor.IEditorOptions;

export function joinFlow(
  { scroller, body, header, onHeight }: EditorFlow,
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
  const follow = () => {
    if (block === null || host.clientHeight === 0) return;
    const passed = host.getBoundingClientRect().top - block.getBoundingClientRect().top - above();
    const top = Math.max(0, Math.round(passed));
    if (main.getScrollTop() !== top) main.setScrollTop(top);
  };
  const show = (side: editor.ICodeEditor, first: number, last: number, centred: boolean) => {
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
    });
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
      if (scrollTopChanged) follow();
    }),
  ];
  return {
    measure,
    bring: (side, first, last) => {
      show(side, first, last, true);
    },
    stop: () => {
      outer?.removeEventListener("scroll", follow);
      host.removeEventListener("wheel", wheel, early);
      host.removeEventListener("touchstart", touch, early);
      for (const listener of listening) listener.dispose();
    },
  };
}
