import { deckName } from "../../shared/deck.ts";
import type { SessionTab } from "../sessions/use-sessions.ts";
import { pixelLabel } from "../sessions/session-pixel.ts";
import { rowRing } from "../ui/row-look.ts";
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
  const edge = shown
    ? "border-ctl bg-sel"
    : line.needs
      ? "border-[color-mix(in_srgb,var(--signal)_50%,var(--line))] bg-bg hover:bg-hover"
      : "border-line bg-bg hover:bg-hover";
  return (
    <button
      type="button"
      data-testid="deck-plate"
      data-needs={line.needs ? "true" : undefined}
      aria-current={shown ? "page" : undefined}
      aria-label={[deckName, state, line.text].filter(Boolean).join(", ")}
      onClick={onOpen}
      className={`mb-[10px] grid w-full flex-none grid-cols-[28px_1fr_auto] items-center gap-x-[10px] gap-y-px rounded-[10px] border px-[10px] pt-[9px] pb-[10px] text-left ${edge} ${rowRing}`}
    >
      <span className="row-span-2">
        <DeckTile size={28} />
      </span>
      <span className="text-[13px] leading-4 font-semibold text-fg">{deckName}</span>
      <span className="flex items-center gap-[6px]">
        {tabs.length > 0 && (
          <>
            <StatusPixel state={pixel} size={6} />
            <span data-testid="deck-count" className="font-pixel text-[11px] text-dim">
              {tabs.length}
            </span>
          </>
        )}
      </span>
      <span
        data-testid="deck-line"
        className={`col-span-2 truncate text-[12px] leading-4 ${line.needs ? "text-sigfg" : "text-dim"}`}
      >
        {line.text}
      </span>
    </button>
  );
}
