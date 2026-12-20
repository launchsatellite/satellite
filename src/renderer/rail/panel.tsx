import type { ReactNode } from "react";
import { Icon } from "../ui/icon.tsx";
import { rowRing } from "../ui/row-look.ts";
import { panelHeaderId, type PanelId } from "./rail-panels.ts";

export interface PanelView {
  id: PanelId;
  count?: string | undefined;
  summary: ReactNode;
  body: ReactNode;
}

const names: Record<PanelId, string> = {
  cloud: "Cloud",
  ready: "Ready",
  changes: "Changes",
  worktrees: "Worktrees",
  running: "Running",
  commits: "Commits",
  files: "Files",
};

export function Panel({
  view: { id, count, summary, body },
  open,
  onToggle,
}: {
  view: PanelView;
  open: boolean;
  onToggle: () => void;
}) {
  const header = panelHeaderId(id);
  return (
    <section data-panel={id}>
      <h2 className="sticky top-0 z-10 border-t border-line bg-win [container-type:scroll-state]">
        <button
          type="button"
          id={header}
          data-testid={header}
          data-count={count}
          aria-expanded={open}
          aria-controls={`${header}-body`}
          onClick={onToggle}
          className={`flex h-9 w-full items-center gap-2 border-b border-transparent px-3 text-left text-[12.5px] font-semibold text-fg hover:bg-hover [@container_scroll-state(stuck:top)]:border-line ${rowRing}`}
        >
          <span className="flex flex-none text-dim">
            <Icon name={open ? "chevron-down" : "chevron-right"} size={13} />
          </span>
          <span className="flex-none">{names[id]}</span>
          {count !== undefined && (
            <span className="flex-none font-pixel text-[11px] font-normal text-dim">{count}</span>
          )}
          <span
            data-testid={`${header}-summary`}
            className="ml-auto flex min-w-0 items-center gap-[7px] truncate text-[12px] font-normal text-dim"
          >
            {summary}
          </span>
        </button>
      </h2>
      <div
        id={`${header}-body`}
        data-testid={`${header}-body`}
        hidden={!open}
        className="pt-1 pb-3"
      >
        {body}
      </div>
    </section>
  );
}
