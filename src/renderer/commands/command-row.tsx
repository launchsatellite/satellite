import { Button } from "@base-ui/react/button";
import { cn } from "cn";
import { Icon, type IconName } from "../ui/icon.tsx";
import { KeyHint } from "../ui/key-hint.tsx";
import { rowRing } from "../ui/row-look.ts";
import type { CommandId } from "./command-registry.ts";
import { commandShortcut, useCommands } from "./commands-context.tsx";

interface CommandRowProps {
  command: CommandId;
  icon: IconName;
  text: string;
  testId: string;
  className: string;
  hint?: boolean;
}

export function CommandRow({
  command,
  icon,
  text,
  testId,
  className,
  hint = true,
}: CommandRowProps) {
  const found = useCommands().get(command);
  const shortcut = found === undefined || !hint ? undefined : commandShortcut(found);
  return (
    <Button
      type="button"
      disabled={found?.available === false}
      focusableWhenDisabled
      data-testid={testId}
      onClick={found?.run}
      className={cn(
        "flex h-7 min-w-0 items-center gap-2 rounded-[6px] px-2 text-[12.5px] whitespace-nowrap text-fg2 data-disabled:opacity-[0.38]",
        rowRing,
        className,
      )}
    >
      <span className="flex-none text-dim">
        <Icon name={icon} size={14} />
      </span>
      <span className="min-w-0 truncate">{text}</span>
      {shortcut !== undefined && (
        <span className="ml-auto flex-none">
          <KeyHint keys={shortcut} />
        </span>
      )}
    </Button>
  );
}
