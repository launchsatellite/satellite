export function TerminalWaiting({ sentence }: { sentence: string }) {
  return (
    <div
      role="status"
      data-testid="terminal-waiting"
      className="terminal-waiting pointer-events-none absolute inset-0 z-[4] grid grid-rows-[minmax(0,2fr)_auto_minmax(0,3fr)] justify-items-center bg-bg"
    >
      <div className="row-start-2 flex flex-col items-center gap-3">
        <div aria-hidden className="flex gap-1">
          <span className="size-2 rounded-[2px]" />
          <span className="size-2 rounded-[2px]" />
          <span className="size-2 rounded-[2px]" />
        </div>
        <p className="text-[13px] text-fg2">{sentence}</p>
      </div>
    </div>
  );
}
