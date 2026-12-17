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
}

export function DeckPlate({ tabs, pixel, shown, onOpen }: DeckPlateProps) {
  const line = plateLine(tabs);
  const state = tabs.length === 0 ? undefined : pixelLabel(pixel);
  return (
    <Plate
      testId="deck-plate"
      label={[deckName, state, line.text].filter(Boolean).join(", ")}
      current={shown && "page"}
      needs={line.needs}
      onOpen={onOpen}
      className="mb-[10px]"
      tile={<DeckTile size={28} />}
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
    />
  );
}
