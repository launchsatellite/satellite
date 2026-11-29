import { Menu } from "@base-ui/react/menu";
import { useId, useLayoutEffect } from "react";
import { useCommands } from "../commands/commands-context.tsx";
import type { CommandId } from "../commands/command-registry.ts";
import { Icon, type IconName } from "../ui/icon.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import type { RemoteWords } from "./worktree-words.ts";

interface WorkspaceMenuProps {
  base: string | null;
  remote: RemoteWords | null;
  branch: string | null;
  archivable: boolean;
  onCopyBranch: () => void;
  onOpenChange: (open: boolean) => void;
  onGone: (focused: boolean) => void;
}

function Item({
  icon,
  label,
  testId,
  danger = false,
  disabled = false,
  onClick,
}: {
  icon?: IconName;
  label: string;
  testId: string;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Menu.Item
      data-testid={testId}
      disabled={disabled}
      onClick={onClick}
      className={`flex h-7 items-center gap-2 rounded-[6px] px-2 text-[13px] whitespace-nowrap outline-none select-none data-disabled:opacity-[0.38] data-highlighted:not-data-disabled:bg-accent data-highlighted:not-data-disabled:text-on-accent data-highlighted:data-disabled:bg-hover ${danger ? "text-danger" : "text-fg"}`}
    >
      <span className="flex size-4 flex-none items-center justify-center">
        {icon !== undefined && <Icon name={icon} />}
      </span>
      {label}
    </Menu.Item>
  );
}

const line = <Menu.Separator className="-mx-1 my-1 h-px bg-line" />;

export function WorkspaceMenu({
  base,
  remote,
  branch,
  archivable,
  onCopyBranch,
  onOpenChange,
  onGone,
}: WorkspaceMenuProps) {
  const commands = useCommands();
  const facts = useId();
  const command = (id: CommandId) => () => commands.get(id)?.run();
  const told = base !== null || remote !== null;
  useLayoutEffect(
    () => () => {
      onGone(document.activeElement?.closest("[data-testid^='workspace-menu']") != null);
    },
    [onGone],
  );
  return (
    <Menu.Root modal={false} onOpenChange={onOpenChange}>
      <Menu.Trigger
        data-testid="workspace-menu"
        aria-label="More for this workspace"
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
            data-testid="workspace-menu-items"
            aria-describedby={told ? facts : undefined}
            className="max-w-[min(320px,var(--available-width))] min-w-[220px] rounded-[10px] border border-line bg-raised p-1 shadow-raised outline-none [app-region:no-drag]"
          >
            <Item
              icon="branch"
              label="Copy branch name"
              testId="copy-branch"
              disabled={branch === null}
              onClick={onCopyBranch}
            />
            {told && (
              <div id={facts} className="py-1 pr-2 pl-8 text-[12px] text-dim">
                {base !== null && (
                  <p data-testid="workspace-base" className="truncate leading-5">
                    from{" "}
                    <span dir="ltr" className="font-mono [unicode-bidi:isolate]">
                      <VisibleName text={base} />
                    </span>
                  </p>
                )}
                {remote !== null && (
                  <p data-testid="workspace-tracking" className="leading-5">
                    {remote.counts}
                    <span className="block text-[11.5px] leading-4">{remote.note}</span>
                  </p>
                )}
              </div>
            )}
            {line}
            {archivable && (
              <Item
                icon="archive"
                label="Archive"
                testId="archive-workspace"
                onClick={command("workspace.archive")}
              />
            )}
            <Item
              label="Remove this repo"
              testId="remove-project"
              danger
              onClick={command("project.remove")}
            />
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
