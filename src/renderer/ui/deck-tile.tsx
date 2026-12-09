import { Twin } from "./twin.tsx";

const framed = {
  28: "size-7 rounded-[7px]",
  56: "size-14 rounded-[14px]",
};

export function DeckTile({ size }: { size: 14 | 18 | 28 | 56 }) {
  if (size === 14 || size === 18) {
    return (
      <span data-testid="deck-tile" aria-hidden="true" className="grid flex-none text-fg">
        <Twin height={size} />
      </span>
    );
  }
  return (
    <span
      data-testid="deck-tile"
      aria-hidden="true"
      className={`grid flex-none place-items-center border border-ctl bg-hover text-fg ${framed[size]}`}
    >
      <Twin height={Math.round(size * 0.43)} />
    </span>
  );
}
