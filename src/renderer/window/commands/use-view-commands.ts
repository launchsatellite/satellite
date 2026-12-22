import { type Dispatch, type SetStateAction, useMemo } from "react";
import { visibleText } from "../../../shared/visible-text.ts";
import type { InstalledView } from "../../extensions/use-installed-views.ts";
import type { PaletteMode } from "../../palette/palette.tsx";
import type { CommandSpec } from "./guarded.ts";

interface ViewCommandsInput {
  railViews: readonly InstalledView[];
  tabViews: readonly InstalledView[];
  railViewsOpenable: boolean;
  viewsOpenable: boolean;
  shownViews: string;
  showRail: () => void;
  showRailTab: (key: string) => void;
  openView: (key: string) => void;
  reloadView: (key: string) => void;
  setPalette: Dispatch<SetStateAction<PaletteMode | null>>;
}

export function useViewCommands({
  railViews,
  tabViews,
  railViewsOpenable,
  viewsOpenable,
  shownViews,
  showRail,
  showRailTab,
  openView,
  reloadView,
  setPalette,
}: ViewCommandsInput): readonly CommandSpec[] {
  return useMemo(
    () => [
      ...railViews.map((view) => ({
        id: `extension.show-${view.testKey}` as const,
        title: `Show ${visibleText(view.title)}`,
        available: railViewsOpenable,
        run: () => {
          setPalette(null);
          showRail();
          showRailTab(view.key);
        },
      })),
      ...tabViews.map((view) => ({
        id: `extension.open-${view.testKey}` as const,
        title: `Open ${visibleText(view.title)}`,
        available: viewsOpenable,
        run: () => {
          setPalette(null);
          openView(view.key);
        },
      })),
      {
        id: "extension.reload",
        title: "Reload this view",
        available: shownViews !== "",
        run: () => {
          for (const key of shownViews.split("\n")) reloadView(key);
        },
      },
    ],
    [
      railViews,
      tabViews,
      railViewsOpenable,
      viewsOpenable,
      shownViews,
      showRail,
      showRailTab,
      openView,
      reloadView,
      setPalette,
    ],
  );
}
