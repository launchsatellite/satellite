import { Menu } from "@base-ui/react/menu";
import { useLayoutEffect, useRef, useState } from "react";
import { visibleText } from "../../shared/visible-text.ts";
import { Icon } from "../ui/icon.tsx";
import { MenuItem, menuLook } from "../ui/menu.tsx";
import { Tab, Tabs } from "../ui/tabs.tsx";
import { VisibleName } from "../ui/visible-name.tsx";

export interface RailTabView {
  key: string;
  testKey: string;
  title: string;
}

interface RailTabsProps {
  views: readonly RailTabView[];
  shown: string;
  onShow: (key: string) => void;
  holder: { label: string; onGo: () => void } | null;
  holderId: string;
  title: string;
}

export const workspaceTab = "workspace";
export const workspacePanelId = "rail-workspace";

const tabLook = "w-auto text-[13px] font-semibold";
const viewLook = `${tabLook} max-w-[92px]`;
const workspaceLook = `${tabLook} max-w-40`;
const gap = 2;
const chevron = 24;

function fitted(widths: readonly number[], first: number, room: number, shownAt: number): number[] {
  const all = widths.reduce((sum, width) => sum + gap + width, first);
  if (all <= room) return widths.map((_, index) => index);
  const budget = room - gap - chevron;
  const visible: number[] = [];
  let used = first;
  for (const [index, width] of widths.entries()) {
    if (used + gap + width > budget) break;
    visible.push(index);
    used += gap + width;
  }
  if (shownAt === -1 || visible.includes(shownAt)) return visible;
  const shownWidth = widths[shownAt] ?? 0;
  while (visible.length > 0 && used + gap + shownWidth > budget) {
    const last = visible.pop();
    used -= gap + (last === undefined ? 0 : (widths[last] ?? 0));
  }
  return [...visible, shownAt];
}

function OverflowMenu({
  views,
  shown,
  onShow,
}: {
  views: readonly RailTabView[];
  shown: string;
  onShow: (key: string) => void;
}) {
  const chosen = useRef<string>(undefined);
  return (
    <Menu.Root
      modal={false}
      onOpenChangeComplete={(open) => {
        if (open || chosen.current === undefined) return;
        const key = chosen.current;
        chosen.current = undefined;
        onShow(key);
      }}
    >
      <Menu.Trigger
        data-testid="rail-tabs-more"
        aria-label="More views"
        className="inline-flex h-6 w-6 flex-none items-center justify-center rounded-[6px] text-fg2 hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent data-popup-open:bg-hover"
      >
        <Icon name="chevron-down" />
      </Menu.Trigger>
      <Menu.Portal data-popup="">
        <Menu.Positioner
          side="bottom"
          align="end"
          sideOffset={4}
          collisionPadding={8}
          className="z-[60] outline-none"
        >
          <Menu.Popup
            data-testid="rail-tabs-more-items"
            className={`${menuLook} max-h-(--available-height) overflow-y-auto`}
          >
            {views.map((view) => (
              <MenuItem
                key={view.key}
                icon={view.key === shown ? "check" : undefined}
                label={visibleText(view.title)}
                note={view.key === shown ? "shown" : undefined}
                testId={`rail-more-${view.testKey}`}
                onClick={() => {
                  chosen.current = view.key;
                }}
              />
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function RailTabs({ views, shown, onShow, holder, holderId, title }: RailTabsProps) {
  const row = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  const [widths, setWidths] = useState<{ first: number; views: number[] }>({ first: 0, views: [] });
  const titles = views.map((view) => view.title).join("\n");
  const label = holder === null ? title : `Inside ${holder.label}`;

  useLayoutEffect(() => {
    const element = measure.current;
    if (element === null) return;
    const [first, ...rest] = [...element.children].map((child) =>
      Math.ceil(child.getBoundingClientRect().width),
    );
    setWidths({ first: first ?? 0, views: rest });
  }, [titles, label]);

  useLayoutEffect(() => {
    const element = row.current;
    if (element === null) return;
    const observer = new ResizeObserver(() => {
      setRoom(element.clientWidth);
    });
    observer.observe(element);
    setRoom(element.clientWidth);
    return () => {
      observer.disconnect();
    };
  }, []);

  const shownAt = views.findIndex((view) => view.key === shown);
  const visible =
    widths.views.length === views.length
      ? fitted(widths.views, widths.first, room, shownAt)
      : views.map((_, index) => index);
  const overflow = visible.length < views.length;

  return (
    <div ref={row} className="relative flex min-w-0 flex-1 items-center gap-0.5">
      <div
        ref={measure}
        aria-hidden
        className="pointer-events-none invisible absolute top-0 left-0 flex whitespace-nowrap"
      >
        {[label, ...views.map((view) => view.title)].map((title, index) => (
          <span
            key={`${String(index)} ${title}`}
            className={`flex h-7 items-center px-[9px] ${index === 0 ? "max-w-40 gap-[6px]" : "max-w-[92px]"} text-[13px] font-semibold`}
          >
            {index === 0 && holder !== null && <Icon name="arrow-left" size={13} />}
            <span className="min-w-0 truncate">
              <VisibleName text={title} />
            </span>
          </span>
        ))}
      </div>
      <Tabs
        label="Rail views"
        value={shown}
        onChange={onShow}
        testId="rail-tabs"
        className="min-w-0 overflow-hidden"
      >
        <span data-guide="views" className="flex min-w-0">
          <Tab
            value={workspaceTab}
            id={holder === null ? "rail-tab-workspace" : holderId}
            testId={holder === null ? "rail-tab-workspace" : holderId}
            panel={workspacePanelId}
            tooltip={holder === null ? undefined : visibleText(label)}
            onPress={shown === workspaceTab ? holder?.onGo : undefined}
            className={workspaceLook}
          >
            {holder !== null && (
              <span className="flex flex-none text-dim">
                <Icon name="arrow-left" size={13} />
              </span>
            )}
            <span dir="ltr" className="min-w-0 truncate [unicode-bidi:isolate]">
              {holder === null ? (
                label
              ) : (
                <>
                  Inside <VisibleName text={holder.label} />
                </>
              )}
            </span>
          </Tab>
        </span>
        {visible.map((index) => {
          const view = views[index];
          if (view === undefined) return null;
          return (
            <Tab
              key={view.key}
              value={view.key}
              id={`rail-tab-${view.testKey}`}
              testId={`rail-tab-${view.testKey}`}
              panel="rail-view"
              tooltip={visibleText(view.title)}
              className={viewLook}
            >
              <span dir="ltr" className="min-w-0 truncate [unicode-bidi:isolate]">
                <VisibleName text={view.title} />
              </span>
            </Tab>
          );
        })}
      </Tabs>
      {overflow && <OverflowMenu views={views} shown={shown} onShow={onShow} />}
    </div>
  );
}
