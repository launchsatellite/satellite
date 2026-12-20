import { Menu } from "@base-ui/react/menu";
import { useRef } from "react";
import type { AgentKey } from "../../shared/bridge-contract.ts";
import { useOfferedAgents } from "../agents/agents-context.tsx";
import { Icon, type IconName } from "../ui/icon.tsx";
import { MenuItem, menuLine, menuLook } from "../ui/menu.tsx";

interface AgentMenuProps {
  label: string;
  testId: string;
  agent: AgentKey;
  onAgent: (agent: AgentKey) => void;
  last?: readonly { icon?: IconName; label: string; testId: string; run: () => void }[];
  disabled?: boolean;
  size?: "default" | "small" | "large";
  look?: "quiet" | "primary" | "secondary";
}

const sizes = { default: "h-7 w-6", small: "h-6 w-5", large: "h-10 w-10" };
const looks = {
  quiet: "rounded-[6px] text-fg2 hover:bg-hover data-popup-open:bg-hover",
  primary:
    "rounded-[8px] rounded-l-[3px] bg-pri-bg text-pri-fg hover:brightness-110 data-popup-open:brightness-110",
  secondary:
    "rounded-[8px] rounded-l-[3px] border border-ctl bg-bg text-fg hover:bg-hover data-popup-open:bg-hover",
};

export function AgentMenu({
  label,
  testId,
  agent,
  onAgent,
  last = [],
  disabled = false,
  size = "default",
  look = "quiet",
}: AgentMenuProps) {
  const choices = useOfferedAgents();
  const chosen = useRef<() => void>(undefined);
  const returnsFocus = useRef(true);
  const choose = (run: () => void) => {
    chosen.current = run;
    returnsFocus.current = false;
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
        data-testid={testId}
        aria-label={label}
        disabled={disabled}
        className={`inline-flex flex-none items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-[0.38] ${looks[look]} ${sizes[size]}`}
      >
        <Icon name="chevron-down" />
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
            data-testid={`${testId}-items`}
            finalFocus={() => returnsFocus.current}
            className={`${menuLook} max-h-(--available-height) overflow-y-auto`}
          >
            {choices.map((choice) => (
              <MenuItem
                key={choice.agent}
                icon={choice.agent === agent ? "check" : undefined}
                label={choice.name}
                note={choice.agent === agent ? "selected" : undefined}
                testId={`new-${choice.testKey}`}
                onClick={() => {
                  choose(() => {
                    onAgent(choice.agent);
                  });
                }}
              />
            ))}
            {last.length > 0 && menuLine}
            {last.map((item) => (
              <MenuItem
                key={item.testId}
                icon={item.icon}
                label={item.label}
                testId={item.testId}
                onClick={() => {
                  choose(item.run);
                }}
              />
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
