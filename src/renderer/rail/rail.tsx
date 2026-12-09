import { useEffect, useLayoutEffect, useRef, type FocusEvent, type ReactNode } from "react";
import { isLost } from "../changes/lost-focus.ts";
import { CommandButton } from "../commands/commands-context.tsx";
import { Icon } from "../ui/icon.tsx";
import { rowLook, rowRing } from "../ui/row-look.ts";
import { StatusPixel } from "../ui/status-pixel.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { TopRow, type Frame } from "../window/top-row.tsx";
import { Panel, type PanelView } from "./panel.tsx";
import { panelAfter, panelHeaderId, panelIds } from "./rail-panels.ts";
import { RailTabs, workspacePanelId, workspaceTab, type RailTabView } from "./rail-tabs.tsx";
import type { RailPanels } from "./use-rail-panels.ts";

interface RailProps {
  frameLeft: number;
  frame: Frame;
  folded: boolean;
  open: boolean;
  needsYou: boolean;
  holder: { label: string; onGo: () => void } | null;
  title: string;
  place: string | null;
  settled: boolean;
  views: readonly (PanelView | false)[];
  panels: RailPanels;
  tabs: readonly RailTabView[];
  tab: string;
  onTab: (key: string) => void;
  viewPane: ReactNode;
}

interface Reading {
  place: string;
  panel: string;
  at: number;
}

const holderId = "rail-holder";

function sectionsIn(area: HTMLElement): HTMLElement[] {
  return [...area.querySelectorAll<HTMLElement>("[data-panel]")];
}

function readingIn(area: HTMLElement, place: string): Reading | null {
  const top = area.scrollTop;
  const section = sectionsIn(area).find((each) => each.offsetTop + each.offsetHeight > top);
  const panel = section?.dataset["panel"];
  return section === undefined || panel === undefined
    ? null
    : { place, panel, at: section.offsetTop - top };
}

function FoldedRail({ needsYou }: { needsYou: boolean }) {
  const label = needsYou ? "Show the rail, needs you" : "Show the rail";
  return (
    <span data-guide="views" className="relative flex self-center">
      <CommandButton
        command="rail.toggle"
        variant="ghost"
        size="small"
        icon="rail"
        label={label}
        tooltip={label}
        expanded={false}
        testId="rail-open"
      />
      {needsYou && (
        <span
          data-testid="rail-needs-you"
          className="pointer-events-none absolute top-0 right-0 flex"
        >
          <StatusPixel state="needs-you" size={6} />
        </span>
      )}
    </span>
  );
}

const restoreMs = 2000;

export function Rail({
  frame,
  frameLeft,
  folded,
  open,
  needsYou,
  holder,
  title,
  place,
  settled,
  views: every,
  panels,
  tabs,
  tab,
  onTab,
  viewPane,
}: RailProps) {
  const area = useRef<HTMLDivElement>(null);
  const reading = useRef<Reading | null>(null);
  const waiting = useRef<number | null>(null);
  const content = useRef<HTMLDivElement>(null);
  const settledAt = useRef<string | null>(null);
  const inside = useRef<string | null>(null);
  const done = useRef(panels.asked);
  const { asked, scrollOf, keepScroll } = panels;
  const views = every.filter((view) => view !== false);
  const shown = views.map(({ id }) => id);
  const order = shown.join(" ");
  const workspaceShown = tabs.length === 0 || tab === workspaceTab;
  const shownOpen = open && workspaceShown;

  useLayoutEffect(() => {
    const element = area.current;
    if (element === null || place === null || !shownOpen) return;
    const wanted = scrollOf(place);
    const restore = () => {
      element.scrollTop = wanted;
      waiting.current = element.scrollTop < Math.floor(wanted) ? element.scrollTop : null;
      reading.current = readingIn(element, place);
    };
    restore();
    if (waiting.current === null || content.current === null) return;
    const observer = new ResizeObserver(() => {
      if (waiting.current !== null) restore();
      else observer.disconnect();
    });
    observer.observe(content.current);
    const timer = setTimeout(() => {
      observer.disconnect();
      if (waiting.current !== null) keepScroll(place, element.scrollTop);
      waiting.current = null;
    }, restoreMs);
    return () => {
      clearTimeout(timer);
      waiting.current = null;
      observer.disconnect();
    };
  }, [place, shownOpen, scrollOf, keepScroll]);

  useLayoutEffect(() => {
    const element = area.current;
    const held = settledAt.current === place;
    settledAt.current = settled && shownOpen ? place : null;
    if (element === null || place === null || !shownOpen) return;
    const before = reading.current;
    const still = held && waiting.current === null && before?.place === place;
    if (still && element.scrollTop === 0) {
      const section = sectionsIn(element).find((each) => each.dataset["panel"] === before.panel);
      if (section !== undefined) element.scrollTop = section.offsetTop - before.at;
    }
    reading.current = readingIn(element, place);
  }, [order, place, shownOpen, settled]);

  useLayoutEffect(() => {
    const element = area.current;
    if (element === null || asked === null || asked === done.current) return;
    if (!shownOpen || asked.place !== place) return;
    done.current = asked;
    waiting.current = null;
    const section = sectionsIn(element).find((each) => each.dataset["panel"] === asked.id);
    if (section !== undefined) element.scrollTop = section.offsetTop;
    keepScroll(asked.place, element.scrollTop);
    if (section === undefined) return;
    if (asked.focus) {
      document.getElementById(panelHeaderId(asked.id))?.focus({ preventScroll: true });
    }
  }, [asked, place, shownOpen, keepScroll]);

  useEffect(() => {
    const lost = inside.current;
    if (lost === null || !shownOpen || !isLost()) return;
    const id = panelIds.find((each) => each === lost);
    const next =
      id === undefined ? (panelAfter("worktrees", shown) ?? "files") : panelAfter(id, shown);
    const target =
      id === "worktrees" && next !== id && holder !== null
        ? holderId
        : next === undefined
          ? undefined
          : panelHeaderId(next);
    if (target !== undefined) document.getElementById(target)?.focus();
  });

  const stopWaiting = () => {
    if (waiting.current !== null && place !== null && area.current !== null) {
      keepScroll(place, area.current.scrollTop);
    }
    waiting.current = null;
  };
  const enter = (event: FocusEvent<HTMLElement>) => {
    const part = event.target.closest<HTMLElement>("[data-panel]")?.dataset["panel"];
    inside.current = part ?? (event.target.id === holderId ? holderId : null);
  };
  const leave = (event: FocusEvent<HTMLElement>) => {
    const next = event.relatedTarget;
    if (!(next instanceof Node) || !event.currentTarget.contains(next)) inside.current = null;
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden" onFocus={enter} onBlur={leave}>
      {place === null || folded ? (
        <TopRow frame={frame} left={frameLeft} right={0} className="h-11" />
      ) : (
        <TopRow frame={frame} left={frameLeft} right={0} className="h-11 gap-2">
          {tabs.length > 0 ? (
            <RailTabs
              views={tabs}
              shown={tab}
              onShow={onTab}
              holder={holder}
              holderId={holderId}
              title={title}
            />
          ) : (
            <span data-guide="views" className="flex min-w-0">
              {holder === null ? (
                <span className="px-1 text-[13px] font-semibold text-fg">{title}</span>
              ) : (
                <button
                  type="button"
                  id={holderId}
                  data-testid={holderId}
                  onClick={holder.onGo}
                  className={`flex h-7 min-w-0 items-center gap-[6px] px-1 text-[12.5px] text-fg2 ${rowLook(false)} ${rowRing}`}
                >
                  <span className="flex flex-none text-dim">
                    <Icon name="arrow-left" size={13} />
                  </span>
                  <span dir="ltr" className="truncate [unicode-bidi:isolate]">
                    Inside <VisibleName text={holder.label} />
                  </span>
                </button>
              )}
            </span>
          )}
          {tabs.length === 0 && <span className="flex-1" />}
          <CommandButton
            command="rail.toggle"
            variant="ghost"
            size="small"
            icon="rail"
            label="Hide the rail"
            tooltip="Hide the rail"
            testId="rail-hide"
          />
        </TopRow>
      )}
      {place !== null && folded && <FoldedRail needsYou={needsYou} />}
      <div
        ref={area}
        hidden={folded || place === null || !workspaceShown}
        {...(tabs.length === 0
          ? {}
          : {
              role: "tabpanel",
              id: workspacePanelId,
              "aria-labelledby": holder === null ? "rail-tab-workspace" : holderId,
            })}
        data-testid="rail-page"
        data-settled={panels.settled}
        onWheel={stopWaiting}
        onPointerDown={stopWaiting}
        onKeyDown={stopWaiting}
        onClick={stopWaiting}
        onFocus={stopWaiting}
        onScroll={(event) => {
          const element = event.currentTarget;
          if (place === null || !open || element.clientHeight === 0) return;
          if (waiting.current === element.scrollTop) return;
          waiting.current = null;
          keepScroll(place, element.scrollTop);
          reading.current = readingIn(element, place);
        }}
        className="relative min-h-0 flex-1 scroll-pt-[37px] overflow-y-auto [scrollbar-gutter:stable]"
      >
        <div ref={content}>
          {views.map((view) => (
            <Panel
              key={view.id}
              view={view}
              open={panels.isOpen(view.id)}
              onToggle={() => {
                const element = area.current;
                const section =
                  element && sectionsIn(element).find((each) => each.dataset["panel"] === view.id);
                if (element && section && panels.isOpen(view.id)) {
                  element.scrollTop = Math.min(element.scrollTop, section.offsetTop);
                }
                panels.toggle(view.id);
              }}
            />
          ))}
        </div>
      </div>
      <div
        role="tabpanel"
        id="rail-view"
        aria-labelledby={`rail-tab-${tabs.find((each) => each.key === tab)?.testKey ?? ""}`}
        hidden={workspaceShown || folded || place === null}
        className="flex min-h-0 flex-1 flex-col"
      >
        {viewPane}
      </div>
    </div>
  );
}
