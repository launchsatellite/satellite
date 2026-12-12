import type { PixelState } from "./status-pixel.tsx";

interface WorkspaceIconProps {
  state: PixelState;
  testId?: string | undefined;
  label?: string | undefined;
}

const fills: Record<Exclude<PixelState, "running">, string> = {
  idle: "fill-idle",
  working: "fill-working",
  ready: "fill-volt",
  done: "fill-lilac",
  "needs-you": "fill-signal",
};
const edges: Partial<Record<PixelState, string>> = {
  ready: "stroke-volt-edge",
  done: "stroke-lilac-edge",
  "needs-you": "stroke-sigfg",
};
const frames: Partial<Record<PixelState, string>> = { ...edges, working: "stroke-working" };

export function WorkspaceIcon({ state, testId, label }: WorkspaceIconProps) {
  const edge = edges[state];
  return (
    <svg
      data-testid={testId}
      data-state={state}
      role={label === undefined ? undefined : "img"}
      aria-label={label}
      aria-hidden={label === undefined ? true : undefined}
      viewBox="0 0 16 16"
      width={16}
      height={16}
      fill="none"
      className="flex-none"
    >
      <rect
        x="2.5"
        y="2.5"
        width="11"
        height="11"
        rx="2.5"
        strokeWidth={1.5}
        className={frames[state] ?? "stroke-dim"}
      />
      {state === "running" ? (
        <rect
          x="6.125"
          y="6.125"
          width="3.75"
          height="3.75"
          rx="0.75"
          strokeWidth={1.25}
          className="stroke-idle"
        />
      ) : (
        <rect
          x="5.5"
          y="5.5"
          width="5"
          height="5"
          rx="1"
          className={state === "working" ? `${fills.working} working-steps` : fills[state]}
        />
      )}
      {edge !== undefined && (
        <rect x="6" y="6" width="4" height="4" rx="0.5" strokeWidth={1} className={edge} />
      )}
    </svg>
  );
}
