import { visibleText } from "../../shared/visible-text.ts";
import { Icon } from "../ui/icon.tsx";
import { Tab } from "../ui/tabs.tsx";
import { VisibleName } from "../ui/visible-name.tsx";

export const diffTabValue = "diff";
export const diffTabId = "diff-tab";
export const diffTabPanelId = "diff-tab-panel";

export function DiffTab({ path, onClose }: { path: string; onClose: () => void }) {
  const label = `Changes in ${visibleText(path)}`;
  return (
    <Tab
      value={diffTabValue}
      id={diffTabId}
      panel={diffTabPanelId}
      testId="diff-tab"
      label={label}
      tooltip={label}
      close={{ label: "Close the diff", testId: "diff-tab-close", onClose }}
      data-path={path}
      className="max-w-[200px] min-w-0"
    >
      <span className="flex-none">
        <Icon name="diff" size={13} />
      </span>
      <span aria-hidden dir="ltr" className="min-w-0 truncate [unicode-bidi:isolate]">
        <VisibleName text={path.slice(path.lastIndexOf("/") + 1)} />
      </span>
    </Tab>
  );
}
