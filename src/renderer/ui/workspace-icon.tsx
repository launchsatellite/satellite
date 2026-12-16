import type { ReactNode } from "react";
import type { PixelState } from "./status-pixel.tsx";

interface WorkspaceIconProps {
  state: PixelState;
  testId?: string | undefined;
  label?: string | undefined;
}

function Pixel({ x, y }: { x: number; y: number }) {
  return (
    <rect
      x={x}
      y={y}
      width="2.25"
      height="2.25"
      rx=".5"
      fill="currentColor"
      stroke="none"
      className="working-pixel"
    />
  );
}

const marks: Record<PixelState, { look: string; mark: ReactNode }> = {
  idle: {
    look: "text-dim",
    mark: <rect x="5.5" y="5.5" width="5" height="5" rx="1" stroke="none" className="fill-idle" />,
  },
  working: {
    look: "text-working",
    mark: (
      <g>
        <Pixel x={5.5} y={5.5} />
        <Pixel x={8.25} y={5.5} />
        <Pixel x={8.25} y={8.25} />
        <Pixel x={5.5} y={8.25} />
      </g>
    ),
  },
  "needs-you": { look: "text-sigfg", mark: <path d="M8 5.25v3.25M8 10.75h.01" /> },
  ready: { look: "text-volt-edge", mark: <path d="M8 10.75V5.5M5.75 7.75 8 5.5l2.25 2.25" /> },
  done: { look: "text-lilac-edge", mark: <path d="m5.5 8.25 1.75 1.75 3.25-4" /> },
  running: { look: "text-idle", mark: <path d="M6.75 5.75v4.5L10.5 8z" fill="currentColor" /> },
};

export function WorkspaceIcon({ state, testId, label }: WorkspaceIconProps) {
  const { look, mark } = marks[state];
  return (
    <svg
      data-testid={testId}
      data-state={state}
      role={label === undefined ? undefined : "img"}
      aria-label={label}
      aria-hidden={label === undefined ? true : undefined}
      viewBox="0 0 16 16"
      width={14}
      height={14}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`flex-none ${look}`}
    >
      <rect x="2.5" y="2.5" width="11" height="11" rx="2.5" />
      {mark}
    </svg>
  );
}
