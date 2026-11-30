import { Menu } from "@base-ui/react/menu";
import { useRef } from "react";
import type { AgentId } from "../../shared/bridge-contract.ts";
import { Icon, type IconName } from "../ui/icon.tsx";
import { MenuItem, menuLine, menuLook } from "../ui/menu.tsx";
import { agentChoices } from "./session-names.ts";

interface AgentMenuProps {
  label: string;
  testId: string;
  agent: AgentId;
  onAgent: (agent: AgentId) => void;
  last?: { icon?: IconName; label: string; testId: string; run: () => void };
  disabled?: boolean;
  size?: "default" | "small";
}

const sizes = { default: "h-7 w-6", small: "h-6 w-5" };

export function AgentMenu({
  label,
  testId,
  agent,
  onAgent,
  last,
  disabled = false,
  size = "default",
}: AgentMenuProps) {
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
        className={`inline-flex flex-none items-center justify-center rounded-[6px] text-fg2 hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-[0.38] data-popup-open:bg-hover ${sizes[size]}`}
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
            className={menuLook}
          >
            {agentChoices.map((choice) => (
              <MenuItem
                key={choice.agent}
                icon={choice.agent === agent ? "check" : undefined}
                label={choice.label}
                note={choice.agent === agent ? "last used" : undefined}
                testId={`new-${choice.agent}`}
                onClick={() => {
                  choose(() => {
                    onAgent(choice.agent);
                  });
                }}
              />
            ))}
            {last !== undefined && (
              <>
                {menuLine}
                <MenuItem
                  icon={last.icon}
                  label={last.label}
                  testId={last.testId}
                  onClick={() => {
                    choose(last.run);
                  }}
                />
              </>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
