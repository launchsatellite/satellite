import { Menu } from "@base-ui/react/menu";
import { useEffect, useRef, useState } from "react";
import type { CloudCopyView } from "../../shared/bridge-contract.ts";
import { copyActs, showsSteps, type CopyAct } from "../cloud/cloud-words.ts";
import { CopyReadout } from "../cloud/tucked-card.tsx";
import { Icon, type IconName } from "../ui/icon.tsx";
import { MenuItem, menuLine, menuLook } from "../ui/menu.tsx";
import { useSharedNow } from "../ui/shared-now.ts";

interface ProjectMenuProps {
  name: string;
  testId: string;
  missing: boolean;
  pinned: boolean;
  onPin: () => void;
  onNewWorkspace: () => void;
  onAddCloudCopy: (() => void) | undefined;
  copy: CloudCopyView | undefined;
  onCloudAct: (act: CopyAct) => void;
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
  moves?: boolean;
}

function CloudItems({
  copy,
  testId,
  onChoose,
}: {
  copy: CloudCopyView;
  testId: string;
  onChoose: (act: CopyAct) => () => void;
}) {
  const now = useSharedNow();
  return (
    <Menu.Group>
      {menuLine}
      <Menu.GroupLabel className="flex h-7 items-center gap-2 px-2 text-[12px] text-dim">
        <Icon name="cloud" />
        Cloud
        <CopyReadout copy={copy} />
      </Menu.GroupLabel>
      {copyActs(copy, now).map((one) => (
        <MenuItem
          key={one.act}
          label={one.act === "remove" ? "Remove the cloud copy…" : one.name}
          testId={`menu-${testId}-cloud-${one.act}`}
          danger={one.act === "remove"}
          onClick={onChoose(one)}
        />
      ))}
    </Menu.Group>
  );
}

export function ProjectMenu({
  name,
  testId,
  missing,
  pinned,
  onPin,
  onNewWorkspace,
  onAddCloudCopy,
  copy,
  onCloudAct,
  onShowAgents,
  onSettings,
  onMoveUp,
  onMoveDown,
  onRemove,
}: ProjectMenuProps) {
  const chosen = useRef<() => void>(undefined);
  const returnsFocus = useRef(true);
  const trigger = useRef<HTMLButtonElement>(null);
  const [moved, setMoved] = useState(0);
  useEffect(() => {
    if (moved > 0) trigger.current?.focus();
  }, [moved]);
  const opensPage = copy === undefined || showsSteps(copy);
  const items: Item[] = [
    {
      key: "new-workspace",
      icon: "plus",
      label: "New workspace",
      run: missing ? undefined : onNewWorkspace,
    },
    ...(onAddCloudCopy === undefined || !opensPage
      ? []
      : [
          {
            key: "cloud",
            icon: "cloud",
            label: copy === undefined ? "Add a cloud copy" : "Show its cloud steps",
            run: missing ? undefined : onAddCloudCopy,
          } as const,
        ]),
    { key: "agents", icon: "agents", label: "Show its agents", run: onShowAgents },
    { key: "settings", icon: "settings", label: "Project settings", run: onSettings },
    { key: "up", label: "Move up", run: onMoveUp, moves: true },
    { key: "down", label: "Move down", run: onMoveDown, moves: true },
  ];
  const choose =
    (run: () => void, moves = false, keepsFocus = moves) =>
    () => {
      chosen.current = moves
        ? () => {
            run();
            setMoved((count) => count + 1);
          }
        : run;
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
        ref={trigger}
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
            <MenuItem
              label={pinned ? "Unpin" : "Pin"}
              testId={`menu-${testId}-pin`}
              onClick={choose(onPin)}
            />
            {menuLine}
            {items.map(({ key, icon, label, run, moves }) => (
              <MenuItem
                key={key}
                icon={icon}
                label={label}
                testId={`menu-${testId}-${key}`}
                disabled={run === undefined}
                onClick={run === undefined ? () => undefined : choose(run, moves)}
              />
            ))}
            {copy !== undefined && (
              <CloudItems
                copy={copy}
                testId={testId}
                onChoose={(act) =>
                  choose(
                    () => {
                      onCloudAct(act);
                    },
                    false,
                    !act.asks,
                  )
                }
              />
            )}
            {menuLine}
            <MenuItem
              label="Remove this project…"
              testId={`menu-${testId}-remove`}
              danger
              onClick={choose(onRemove)}
            />
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
