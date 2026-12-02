import { Menu } from "@base-ui/react/menu";
import { useRef } from "react";
import { Icon, type IconName } from "../ui/icon.tsx";
import { MenuItem, menuLine, menuLook } from "../ui/menu.tsx";

interface ProjectMenuProps {
  name: string;
  testId: string;
  missing: boolean;
  onNewWorkspace: () => void;
  onShowAgents: () => void;
  onSettings: () => void;
  onMoveUp: (() => void) | undefined;
  onMoveDown: (() => void) | undefined;
  onRemove: () => void;
}
interface Item {
  key: string;
  icon?: IconName;
  label: string;
  run: (() => void) | undefined;
  keepsFocus?: boolean;
}

export function ProjectMenu({
  name,
  testId,
  missing,
  onNewWorkspace,
  onShowAgents,
  onSettings,
  onMoveUp,
  onMoveDown,
  onRemove,
}: ProjectMenuProps) {
  const chosen = useRef<() => void>(undefined);
  const returnsFocus = useRef(true);
  const items: Item[] = [
    {
      key: "new-workspace",
      icon: "plus",
      label: "New workspace",
      run: missing ? undefined : onNewWorkspace,
    },
    { key: "agents", icon: "agents", label: "Show its agents", run: onShowAgents },
    { key: "settings", icon: "settings", label: "Project settings", run: onSettings },
    { key: "up", label: "Move up", run: onMoveUp, keepsFocus: true },
    { key: "down", label: "Move down", run: onMoveDown, keepsFocus: true },
  ];
  const choose =
    (run: () => void, keepsFocus = false) =>
    () => {
      chosen.current = run;
      returnsFocus.current = keepsFocus;
    };
  return (
    <Menu.Root
      modal={false}
      onOpenChange={(open) => {
        if (!open) return;
        chosen.current = undefined;
        returnsFocus.current = true;
      }}
      onOpenChangeComplete={(open) => {
        if (open || chosen.current === undefined) return;
        const run = chosen.current;
        chosen.current = undefined;
        run();
      }}
    >
      <Menu.Trigger
        data-testid={`menu-${testId}`}
        aria-label={`More for ${name}`}
        className="inline-flex size-6 flex-none items-center justify-center rounded-[6px] text-fg2 hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent data-popup-open:bg-hover"
      >
        <Icon name="more" />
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
            data-testid={`menu-${testId}-items`}
            finalFocus={() => returnsFocus.current}
            className={menuLook}
          >
            {items.map(({ key, icon, label, run, keepsFocus }) => (
              <MenuItem
                key={key}
                icon={icon}
                label={label}
                testId={`${testId}-${key}`}
                disabled={run === undefined}
                onClick={run === undefined ? () => undefined : choose(run, keepsFocus)}
              />
            ))}
            {menuLine}
            <MenuItem
              label="Remove this project…"
              testId={`${testId}-remove`}
              danger
              onClick={choose(onRemove)}
            />
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
