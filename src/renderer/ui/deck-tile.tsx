import { Twin } from "./twin.tsx";

export function DeckTile({ size }: { size: 14 | 18 | 28 | 56 }) {
  const shapes = {
    14: "size-[14px] rounded-[4px]",
    18: "size-[18px] rounded-[5px]",
    28: "size-7 rounded-[7px]",
    56: "size-14 rounded-[14px]",
  };
  return (
    <span
      data-testid="deck-tile"
      aria-hidden="true"
      className={`grid flex-none place-items-center border border-ctl bg-hover text-fg ${shapes[size]}`}
    >
      <Twin height={Math.round(size * 0.43)} />
    </span>
  );
}
