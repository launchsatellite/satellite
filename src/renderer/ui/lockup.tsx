const twinPath =
  "M3 0h3v1h-3zM1 1h7v1h-7zM3 2h7v1h-7zM0 3h9v1h-9zM0 4h9v1h-9zM0 5h9v1h-9zM-1 6h7v1h-7zM1 7h7v1h-7zM3 8h3v1h-3z";
const markSize = 14;

export function Twin({ height }: { height: number }) {
  return (
    <svg
      viewBox="-1 0 11 9"
      width={(height * 11) / 9}
      height={height}
      aria-hidden="true"
      shapeRendering="crispEdges"
      className="flex-none"
    >
      <path fill="currentColor" d={twinPath} />
    </svg>
  );
}

export function Lockup({ testId }: { testId: string }) {
  return (
    <div
      data-testid={testId}
      className="flex flex-none items-center gap-2 px-2 pt-[2px] pb-3 font-display text-[17px] leading-none font-bold tracking-[-0.01em] text-fg select-none"
    >
      <Twin height={markSize} />
      satellite
    </div>
  );
}
