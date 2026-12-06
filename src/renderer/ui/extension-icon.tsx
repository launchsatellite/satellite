import { useState } from "react";

const slotCells = [
  [1, 0],
  [2, 0],
  [3, 0],
  [0, 1],
  [4, 1],
  [0, 2],
  [2, 2],
  [4, 2],
  [0, 3],
  [4, 3],
  [1, 4],
  [2, 4],
  [3, 4],
] as const;

export function ExtensionIcon({ icon, testId }: { icon: string | null; testId?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  const box = "size-8 flex-none overflow-hidden rounded-[9px]";
  if (icon !== null && icon !== broken) {
    return (
      <span data-testid={testId} data-icon="own" aria-hidden="true" className={`block ${box}`}>
        <img
          src={`data:image/png;base64,${icon}`}
          alt=""
          draggable={false}
          onError={() => {
            setBroken(icon);
          }}
          className="block size-full object-cover"
        />
      </span>
    );
  }
  return (
    <span
      data-testid={testId}
      data-icon="default"
      aria-hidden="true"
      className={`grid place-items-center bg-hover text-dim inset-ring inset-ring-line ${box}`}
    >
      <svg
        width={15}
        height={15}
        viewBox="0 0 5 5"
        fill="currentColor"
        shapeRendering="crispEdges"
        className="block"
      >
        {slotCells.map(([x, y]) => (
          <rect key={`${String(x)} ${String(y)}`} x={x} y={y} width={1} height={1} />
        ))}
      </svg>
    </span>
  );
}
