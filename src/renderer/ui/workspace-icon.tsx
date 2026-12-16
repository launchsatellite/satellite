import { iconShape, type IconName } from "./icon.tsx";
import type { PixelState } from "./status-pixel.tsx";

interface WorkspaceIconProps {
  state: PixelState;
  testId?: string | undefined;
  label?: string | undefined;
}

const marks: Record<Exclude<PixelState, "idle">, { icon: IconName; look: string }> = {
  running: { icon: "running", look: "text-idle" },
  working: { icon: "progress", look: "text-working" },
  "needs-you": { icon: "bell", look: "text-sigfg" },
  ready: { icon: "pull-request", look: "text-volt-edge" },
  done: { icon: "check", look: "text-lilac-edge" },
};

export function WorkspaceIcon({ state, testId, label }: WorkspaceIconProps) {
  const mark = state === "idle" ? undefined : marks[state];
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
      className="flex-none"
    >
      {mark === undefined ? (
        <>
          <rect x="2.5" y="2.5" width="11" height="11" rx="2.5" className="stroke-dim" />
          <rect x="5.5" y="5.5" width="5" height="5" rx="1" stroke="none" className="fill-idle" />
        </>
      ) : (
        <g className={mark.look}>{iconShape(mark.icon)}</g>
      )}
    </svg>
  );
}
