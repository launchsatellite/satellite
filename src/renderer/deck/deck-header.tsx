import { Menu } from "@base-ui/react/menu";
import { useState, type ReactNode } from "react";
import { deckName } from "../../shared/deck.ts";
import { CommandButton } from "../commands/commands-context.tsx";
import { countLabel } from "../processes/process-words.ts";
import { Button } from "../ui/button.tsx";
import { DeckTile } from "../ui/deck-tile.tsx";
import { Icon } from "../ui/icon.tsx";
import { MenuItem, menuLook } from "../ui/menu.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { TopRow, type Frame } from "../window/top-row.tsx";

interface DeckHeaderProps {
  folder: string;
  processes: number;
  onShowProcesses: () => void;
  onReveal: () => void;
  onAddCloud: (() => void) | undefined;
  railHidden: boolean;
  frame: Frame;
  edges: { left: number; right: number };
  lead: ReactNode;
}

export function DeckHeader({
  folder,
  processes,
  onShowProcesses,
  onReveal,
  onAddCloud,
  railHidden,
  frame,
  edges,
  lead,
}: DeckHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <TopRow
      as="header"
      frame={menuOpen ? { ...frame, covered: true } : frame}
      left={edges.left}
      right={edges.right}
      pad={[16, 10]}
      testId="deck-header"
      focusable
      className="h-12 min-w-0 gap-[10px] border-b border-line whitespace-nowrap focus:outline-none"
    >
      {lead}
      <h1
        data-testid="workspace-title"
        className="flex flex-none items-center gap-2 text-[14px] font-semibold"
      >
        <DeckTile size={14} />
        {deckName}
      </h1>
      <span
        data-testid="deck-folder"
        dir="ltr"
        className="min-w-0 truncate font-mono text-[12px] text-dim [unicode-bidi:isolate]"
      >
        <VisibleName text={folder} />
      </span>
      {processes > 0 && (
        <Button
          variant="ghost"
          size="small"
          testId="header-processes"
          data-count={processes}
          label={countLabel(processes)}
          tooltip={countLabel(processes)}
          onClick={onShowProcesses}
          className="min-w-0 flex-none gap-[5px] px-[7px] font-pixel font-normal text-dim"
        >
          <Icon name="running" size={13} />
          <span aria-hidden="true">{processes}</span>
        </Button>
      )}
      <span className="flex-1" />
      <span className="flex flex-none items-center gap-1">
        <Menu.Root modal={false} onOpenChange={setMenuOpen}>
          <Menu.Trigger
            data-testid="deck-menu"
            aria-label="More for the Deck"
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
              <Menu.Popup data-testid="deck-menu-items" className={menuLook}>
                <MenuItem
                  icon="folder"
                  label="Show in the file manager"
                  testId="deck-reveal"
                  onClick={onReveal}
                />
                {onAddCloud !== undefined && (
                  <MenuItem
                    icon="cloud"
                    label="Add a cloud copy"
                    testId="deck-add-cloud"
                    onClick={onAddCloud}
                  />
                )}
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
        {railHidden && (
          <CommandButton
            command="rail.toggle"
            variant="ghost"
            size="small"
            icon="rail"
            label="Show the rail"
            tooltip="Show the rail"
            testId="rail-show"
          />
        )}
      </span>
    </TopRow>
  );
}
