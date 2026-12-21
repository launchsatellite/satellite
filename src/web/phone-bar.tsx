import type { ReactNode } from "react";
import { useCommands } from "../renderer/commands/commands-context.tsx";
import type { CommandId } from "../renderer/commands/command-registry.ts";
import { Icon, type IconName } from "../renderer/ui/icon.tsx";
import { rowLook, rowRing } from "../renderer/ui/row-look.ts";

export function PhoneButton({
  icon,
  label,
  testId,
  expanded,
  onClick,
  children,
}: {
  icon: IconName;
  label: string;
  testId: string;
  expanded?: boolean | undefined;
  onClick: () => void;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={expanded}
      data-testid={testId}
      onClick={onClick}
      className={`relative grid size-11 flex-none place-items-center text-fg2 ${rowLook(false)} ${rowRing}`}
    >
      <Icon name={icon} size={20} />
      {children}
    </button>
  );
}

export function PhoneCommand({
  command,
  ...look
}: {
  command: CommandId;
  icon: IconName;
  label: string;
  testId: string;
  expanded?: boolean;
  children?: ReactNode;
}) {
  const found = useCommands().get(command);
  return found?.available === true ? <PhoneButton {...look} onClick={found.run} /> : null;
}

export function PhoneBar({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <header
      data-testid={testId}
      tabIndex={-1}
      className="flex h-13 flex-none items-center gap-1 bg-win px-2 outline-none"
    >
      {children}
    </header>
  );
}
