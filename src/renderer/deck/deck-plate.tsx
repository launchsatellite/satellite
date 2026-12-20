import type { ReactNode } from "react";
import { CloudBadge } from "../cloud/tucked-card.tsx";
import { deckName } from "../../shared/deck.ts";
import type { SessionTab } from "../sessions/use-sessions.ts";
import { pixelLabel } from "../sessions/session-pixel.ts";
import { Plate } from "../ui/plate.tsx";
import { StatusPixel, type PixelState } from "../ui/status-pixel.tsx";
import { DeckTile } from "../ui/deck-tile.tsx";
import { plateLine } from "./deck-line.ts";

interface DeckPlateProps {
  tabs: readonly SessionTab[];
  pixel: PixelState;
  shown: boolean;
  onOpen: () => void;
  badge: boolean;
  lineEnd: ReactNode;
  tucked: ReactNode;
}

export function DeckPlate({ tabs, pixel, shown, onOpen, badge, lineEnd, tucked }: DeckPlateProps) {
  const line = plateLine(tabs);
  const state = tabs.length === 0 ? undefined : pixelLabel(pixel);
  return (
    <div className="mb-[10px] flex flex-col">
      <Plate
        testId="deck-plate"
        label={[deckName, state, line.text].filter(Boolean).join(", ")}
        current={shown && "page"}
        needs={line.needs}
        onOpen={onOpen}
        tile={
          <CloudBadge shown={badge}>
            <DeckTile size={28} />
          </CloudBadge>
        }
        name={deckName}
        end={
          tabs.length > 0 && (
            <>
              <StatusPixel state={pixel} size={6} />
              <span data-testid="deck-count" className="font-pixel text-[11px] text-dim">
                {tabs.length}
              </span>
            </>
          )
        }
        line={line.text}
        lineTestId="deck-line"
        lineEnd={lineEnd}
      />
      {tucked}
    </div>
  );
}
