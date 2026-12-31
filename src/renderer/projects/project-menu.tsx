import { Menu } from "@base-ui/react/menu";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CloudCopyView } from "../../shared/bridge-contract.ts";
import { copyActs, showsSteps, type CopyAct } from "../cloud/cloud-words.ts";
import { CopyReadout, thisComputer } from "../cloud/tucked-card.tsx";
import { Icon, type IconName } from "../ui/icon.tsx";
import { MenuItem, menuLine, menuLook } from "../ui/menu.tsx";

export interface CloneAct {
  state: "free" | "here" | "elsewhere";
  orphan: string | null;
  onStart: () => void;
  onCancel: () => void;
}
interface ProjectMenuProps {
  name: string;
  testId: string;
  missing: boolean;
  pinned: boolean;
  held: boolean;
  onPin: () => void;
  onNewWorkspace: () => void;
  onAddCloudCopy: (() => void) | undefined;
  copy: CloudCopyView | undefined;
  clone: CloneAct | undefined;
  onConnect: (() => void) | undefined;
  onCloudAct: (act: CopyAct) => void;
  onShowAgents: () => void;
  onSettings: () => void;
  onMoveUp: (() => void) | undefined;
  onMoveDown: (() => void) | undefined;
  onRemove: () => void;
}
type Choose = (run: () => void, moves?: boolean, keepsFocus?: boolean) => () => void;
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
  removeLabel,
  held,
  onConnect,
  onChoose,
}: {
  copy: CloudCopyView;
  testId: string;
  removeLabel: string;
  held: boolean;
  onConnect: (() => void) | undefined;
  onChoose: (act: CopyAct) => () => void;
}) {
  const acts = onConnect === undefined ? copyActs(copy) : [];
  return (
    <Menu.Group>
      <Menu.GroupLabel className="flex h-7 items-center gap-2 px-2 text-[12px] text-dim">
        <Icon name="cloud" />
        Cloud
        <CopyReadout copy={copy} />
      </Menu.GroupLabel>
      {onConnect !== undefined && (
        <MenuItem
          label="Connect Vercel"
          testId={`menu-${testId}-cloud-connect`}
          disabled={held}
          onClick={onConnect}
        />
      )}
      {acts.map((one) => (
        <MenuItem
          key={one.act}
          label={one.act === "remove" ? removeLabel : one.name}
          testId={`menu-${testId}-cloud-${one.act}`}
          danger={one.act === "remove"}
          onClick={onChoose(one)}
        />
      ))}
    </Menu.Group>
  );
}

function RowMenu({
  name,
  testId,
  children,
}: {
  name: string;
  testId: string;
  children: (choose: Choose) => ReactNode;
}) {
  const chosen = useRef<() => void>(undefined);
  const returnsFocus = useRef(true);
  const trigger = useRef<HTMLButtonElement>(null);
  const [moved, setMoved] = useState(0);
  useEffect(() => {
    if (moved > 0) trigger.current?.focus();
  }, [moved]);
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
            {children(choose)}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function ProjectMenu({
  name,
  testId,
  missing,
  pinned,
  held,
  onPin,
  onNewWorkspace,
  onAddCloudCopy,
  copy,
  clone,
  onConnect,
  onCloudAct,
  onShowAgents,
  onSettings,
  onMoveUp,
  onMoveDown,
  onRemove,
}: ProjectMenuProps) {
  const opensPage = copy === undefined || (onConnect === undefined && showsSteps(copy));
  const showAgents: Item = {
    key: "agents",
    icon: "agents",
    label: "Show its agents",
    run: held ? undefined : onShowAgents,
  };
  const settings: Item = {
    key: "settings",
    icon: "settings",
    label: "Project settings",
    run: held ? undefined : onSettings,
  };
  const cloneItem: Item | undefined =
    clone &&
    (clone.state === "here" || clone.orphan !== null
      ? {
          key: "clone-cancel",
          icon: "close",
          label: clone.orphan === null ? "Cancel the clone" : `Cancel the clone of ${clone.orphan}`,
          run: clone.onCancel,
        }
      : {
          key: "clone",
          icon: "computer",
          label: `Clone to ${thisComputer.replace("This", "this")}…`,
          run: clone.state === "free" ? clone.onStart : undefined,
        });
  const localItems: Item[] = [
    {
      key: "new-workspace",
      icon: "plus",
      label: "New workspace",
      run: missing || held ? undefined : onNewWorkspace,
    },
    ...(onAddCloudCopy === undefined || !opensPage
      ? []
      : [
          {
            key: "cloud",
            icon: "cloud",
            label: copy === undefined ? "Add a cloud copy" : "Show its cloud steps",
            run: missing || held ? undefined : onAddCloudCopy,
          } as const,
        ]),
    showAgents,
    settings,
    { key: "up", label: "Move up", run: onMoveUp, moves: true },
    { key: "down", label: "Move down", run: onMoveDown, moves: true },
  ];
  const aloneItems = onConnect === undefined ? [showAgents, settings] : [showAgents];
  const items = cloneItem === undefined ? localItems : [cloneItem, ...aloneItems];
  const removeLabel = clone === undefined ? "Remove the cloud copy…" : "Remove from the cloud…";
  return (
    <RowMenu name={name} testId={testId}>
      {(choose) => (
        <>
          {clone === undefined && (
            <>
              <MenuItem
                label={pinned ? "Unpin" : "Pin"}
                testId={`menu-${testId}-pin`}
                onClick={choose(onPin)}
              />
              {menuLine}
            </>
          )}
          {items.map(({ key, icon, label, run, moves }) => (
            <MenuItem
              key={key}
              icon={icon}
              label={label}
              testId={`menu-${testId}-${key}`}
              disabled={run === undefined}
              onClick={
                run === undefined
                  ? () => undefined
                  : choose(run, moves, moves ?? key.startsWith("clone"))
              }
            />
          ))}
          {copy !== undefined && (
            <>
              {menuLine}
              <CloudItems
                copy={copy}
                testId={testId}
                removeLabel={removeLabel}
                held={held}
                onConnect={onConnect === undefined ? undefined : choose(onConnect)}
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
            </>
          )}
          {clone === undefined && (
            <>
              {menuLine}
              <MenuItem
                label="Remove this project…"
                testId={`menu-${testId}-remove`}
                disabled={held}
                danger
                onClick={choose(onRemove)}
              />
            </>
          )}
        </>
      )}
    </RowMenu>
  );
}

export function CopyMenu({
  name,
  testId,
  copy,
  onCloudAct,
}: {
  name: string;
  testId: string;
  copy: CloudCopyView;
  onCloudAct: (act: CopyAct) => void;
}) {
  return (
    <RowMenu name={name} testId={testId}>
      {(choose) => (
        <CloudItems
          copy={copy}
          testId={testId}
          removeLabel="Remove from the cloud…"
          held={false}
          onConnect={undefined}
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
    </RowMenu>
  );
}
