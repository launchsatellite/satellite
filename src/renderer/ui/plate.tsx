import type { KeyboardEvent, ReactNode } from "react";
import { rowRing } from "./row-look.ts";
import { Tooltip } from "./tooltip.tsx";

interface PlateProps {
  testId: string | undefined;
  label: string;
  tooltip?: string | undefined;
  current: "page" | "true" | false;
  needs: boolean;
  tile: ReactNode;
  name: ReactNode;
  end?: ReactNode;
  line: ReactNode;
  lineEnd?: ReactNode;
  lineTestId?: string | undefined;
  lineState?: string | undefined;
  actions?: ReactNode;
  focus?: boolean;
  className?: string;
  onOpen: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void;
}

export const plateNeedsEdge = "border-[color-mix(in_srgb,var(--signal)_50%,var(--line))]";

export function Plate({
  testId,
  label,
  tooltip,
  current,
  needs,
  tile,
  name,
  end,
  line,
  lineEnd,
  lineTestId,
  lineState,
  actions,
  focus = false,
  className = "",
  onOpen,
  onKeyDown,
}: PlateProps) {
  const edge = current
    ? "border-ctl bg-sel"
    : `${needs ? plateNeedsEdge : "border-line"} bg-bg hover:bg-hover`;
  return (
    <div
      className={`group relative grid flex-none grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-x-[10px] gap-y-px rounded-[10px] border px-[10px] pt-[9px] pb-[10px] text-left ${edge} ${className}`}
    >
      <Tooltip text={tooltip}>
        <button
          type="button"
          data-testid={testId}
          data-needs={needs ? "true" : undefined}
          aria-current={current === false ? undefined : current}
          aria-label={label}
          autoFocus={focus}
          onClick={onOpen}
          onKeyDown={onKeyDown}
          className={`absolute inset-0 rounded-[10px] ${rowRing}`}
        />
      </Tooltip>
      <span className="pointer-events-none row-span-2 flex">{tile}</span>
      <span className="pointer-events-none min-w-0 truncate text-[13px] leading-4 font-semibold text-fg">
        {name}
      </span>
      <span className="pointer-events-none flex items-center gap-[6px] justify-self-end">
        {end}
      </span>
      <span
        data-testid={lineTestId}
        data-state={lineState}
        className={`pointer-events-none col-span-2 flex min-w-0 items-center gap-2 text-[12px] leading-4 ${needs ? "text-sigfg" : "text-dim"}`}
      >
        <span className="min-w-0 shrink-[100] truncate">{line}</span>
        {lineEnd !== undefined && (
          <span className="ml-auto flex max-w-[70%] min-w-0 items-center gap-[6px] text-dim">
            {lineEnd}
          </span>
        )}
      </span>
      {actions}
    </div>
  );
}
