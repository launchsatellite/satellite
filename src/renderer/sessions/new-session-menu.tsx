import { Menu } from "@base-ui/react/menu";
import { useRef } from "react";
import { useCommands } from "../commands/commands-context.tsx";
import { Icon } from "../ui/icon.tsx";
import { MenuItem, menuLine, menuLook } from "../ui/menu.tsx";
import { agentName, terminalName } from "./session-names.ts";

export function NewSessionMenu() {
  const commands = useCommands();
  const chosen = useRef<"session.new" | "terminal.open">(undefined);
  const returnsFocus = useRef(true);
  const choose = (id: "session.new" | "terminal.open") => {
    chosen.current = id;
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
        const id = chosen.current;
        chosen.current = undefined;
        commands.get(id)?.run();
      }}
    >
      <Menu.Trigger
        data-testid="new-session-menu"
        aria-label="More to open"
        className="inline-flex h-6 w-5 flex-none items-center justify-center rounded-[6px] text-fg2 hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent data-popup-open:bg-hover"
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
            data-testid="new-session-items"
            finalFocus={() => returnsFocus.current}
            className={menuLook}
          >
            <MenuItem
              icon="check"
              label={agentName}
              testId="new-claude"
              onClick={() => {
                choose("session.new");
              }}
            />
            {menuLine}
            <MenuItem
              icon="terminal"
              label={terminalName}
              testId="open-terminal"
              onClick={() => {
                choose("terminal.open");
              }}
            />
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
