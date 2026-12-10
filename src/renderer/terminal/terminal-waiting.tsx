export function TerminalWaiting({ sentence }: { sentence: string }) {
  return (
    <div
      role="status"
      data-testid="terminal-waiting"
      className="terminal-waiting pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-bg"
    >
      <div aria-hidden className="flex gap-1">
        <span className="size-2 rounded-[2px]" />
        <span className="size-2 rounded-[2px]" />
        <span className="size-2 rounded-[2px]" />
      </div>
      <p className="text-[13px] text-fg2">{sentence}</p>
    </div>
  );
}
