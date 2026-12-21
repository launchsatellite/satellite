import { Menu } from "@base-ui/react/menu";
import { Icon, type IconName } from "./icon.tsx";

export const menuLook =
  "max-w-[min(320px,var(--available-width))] min-w-[220px] rounded-[10px] border border-line bg-raised p-1 shadow-raised outline-none [app-region:no-drag]";

export const menuLine = <Menu.Separator className="-mx-1 my-1 h-px bg-line" />;

export function MenuItem({
  icon,
  label,
  note,
  testId,
  disabled = false,
  danger = false,
  onClick,
}: {
  icon?: IconName | undefined;
  label: string;
  note?: string | undefined;
  testId: string;
  disabled?: boolean;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <Menu.Item
      data-testid={testId}
      disabled={disabled}
      onClick={onClick}
      className={`flex h-7 items-center gap-2 rounded-[6px] px-2 text-[13px] phone:h-11 phone:text-[15px] whitespace-nowrap outline-none select-none data-disabled:opacity-[0.38] data-highlighted:not-data-disabled:bg-accent data-highlighted:not-data-disabled:text-on-accent data-highlighted:data-disabled:bg-hover ${danger ? "text-danger" : "text-fg"}`}
    >
      <span className="flex size-4 flex-none items-center justify-center">
        {icon !== undefined && <Icon name={icon} />}
      </span>
      <span className="min-w-0 truncate">{label}</span>
      {note !== undefined && <span className="sr-only">, {note}</span>}
    </Menu.Item>
  );
}
