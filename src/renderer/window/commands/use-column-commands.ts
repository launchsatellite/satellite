import { useMemo } from "react";
import { flushSync } from "react-dom";
import { sidebarId } from "../columns.ts";
import { focusColumn } from "../focus-column.ts";
import type { UpdateInterface } from "../interface-state.ts";
import type { CommandSpec } from "./guarded.ts";

interface ColumnCommandsInput {
  sidebarShown: boolean;
  railOpen: boolean;
  nothingOpen: boolean;
  update: UpdateInterface;
  showRail: () => void;
  focusAfterToggle: (focus: { target: string }) => void;
  showSessions: () => void;
}

export function useColumnCommands({
  sidebarShown,
  railOpen,
  nothingOpen,
  update,
  showRail,
  focusAfterToggle,
  showSessions,
}: ColumnCommandsInput): readonly CommandSpec[] {
  return useMemo(
    () => [
      {
        id: "sidebar.toggle",
        title: sidebarShown ? "Hide the sidebar" : "Show the sidebar",
        shortcut: { key: "b" },
        available: true,
        run: () => {
          const inside = document.activeElement?.closest(`#${sidebarId}`) != null;
          const showing = document.activeElement?.closest("[data-testid='sidebar-show']") != null;
          update(
            (current) => ({
              ...current,
              sidebar: current.sidebar === "shown" ? "hidden" : "shown",
            }),
            true,
          );
          if (inside || showing)
            focusAfterToggle({ target: inside ? "sidebar-show" : "sidebar-toggle" });
        },
      },
      {
        id: "rail.toggle",
        title: railOpen ? "Hide the rail" : "Show the rail",
        shortcut: { key: "e" },
        available: !nothingOpen,
        run: () => {
          if (!railOpen) {
            const opener = "[data-testid='rail-open'], [data-testid='rail-show']";
            const showing = document.activeElement?.closest(opener) != null;
            showRail();
            if (showing) focusAfterToggle({ target: "rail-hide" });
          } else {
            const inside = document.activeElement?.closest("[data-testid='column-rail']") != null;
            update((current) => ({ ...current, rail: "hidden" }), true);
            if (inside) {
              requestAnimationFrame(() => {
                document.querySelector<HTMLElement>("[data-testid='rail-show']")?.focus();
              });
            }
          }
        },
      },
      {
        id: "focus.sidebar",
        title: "Focus the sidebar",
        available: true,
        run: () => {
          if (!sidebarShown) {
            flushSync(() => {
              update((current) => ({ ...current, sidebar: "shown" }), true);
            });
          }
          focusColumn("column-sidebar", '[aria-current="true"]');
        },
      },
      {
        id: "focus.repository",
        title: "Focus the repository",
        available: !nothingOpen,
        run: () => {
          if (!railOpen)
            flushSync(() => {
              showRail();
            });
          focusColumn("column-rail", '[data-panel] h2 > [aria-expanded="true"]');
        },
      },
      {
        id: "focus.terminal",
        title: "Focus the terminal",
        available: true,
        run: () => {
          flushSync(() => {
            showSessions();
          });
          focusColumn("column-centre", '[data-testid="terminal"] textarea');
        },
      },
    ],
    [sidebarShown, railOpen, nothingOpen, update, showRail, focusAfterToggle, showSessions],
  );
}
