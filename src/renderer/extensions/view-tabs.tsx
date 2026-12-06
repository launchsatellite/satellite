import { visibleText } from "../../shared/visible-text.ts";
import { Icon } from "../ui/icon.tsx";
import { Tab } from "../ui/tabs.tsx";
import { VisibleName } from "../ui/visible-name.tsx";

export interface CentreView {
  key: string;
  testKey: string;
  title: string;
}

export const viewTabPanelId = "view-tab-panel";

export function viewTabValue(key: string): string {
  return `view:${key}`;
}

export function viewTabId(testKey: string): string {
  return `view-tab-${testKey}`;
}

export function ViewTabs({
  views,
  onClose,
}: {
  views: readonly CentreView[];
  onClose: (key: string) => void;
}) {
  return views.map((view) => {
    const title = visibleText(view.title);
    return (
      <Tab
        key={view.key}
        value={viewTabValue(view.key)}
        id={viewTabId(view.testKey)}
        panel={viewTabPanelId}
        testId={`view-tab-${view.testKey}`}
        tooltip={title}
        close={{
          label: `Close ${title}`,
          testId: `close-view-${view.testKey}`,
          onClose: () => {
            onClose(view.key);
          },
        }}
      >
        <span className="flex-none">
          <Icon name="extension" size={13} />
        </span>
        <span dir="ltr" className="min-w-0 truncate [unicode-bidi:isolate]">
          <VisibleName text={view.title} />
        </span>
      </Tab>
    );
  });
}
