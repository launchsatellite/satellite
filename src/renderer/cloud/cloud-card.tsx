import { useLayoutEffect, useRef, type ReactNode } from "react";
import type { BridgeResult } from "../../shared/bridge-contract.ts";
import { StatusPixel, type PixelState } from "../ui/status-pixel.tsx";

export type Ask = (call: () => Promise<BridgeResult<unknown>>) => void;

export function Row({
  name,
  detail,
  pixel,
  icon,
  testId,
  children,
}: {
  name: string;
  detail?: ReactNode;
  pixel?: PixelState;
  icon?: ReactNode;
  testId?: string;
  children?: ReactNode;
}) {
  return (
    <div
      data-testid={testId}
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line px-4 py-3 first:border-t-0"
    >
      <div className="flex min-w-[220px] flex-1 items-center gap-3">
        {pixel !== undefined && <StatusPixel state={pixel} />}
        {icon}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="text-[13px] break-words text-fg">{name}</p>
          {detail !== undefined && <div className="text-[12px] break-words text-dim">{detail}</div>}
        </div>
      </div>
      {children !== undefined && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">{children}</div>
      )}
    </div>
  );
}

export function CloudCard({
  name,
  testId,
  children,
}: {
  name: string;
  testId: string;
  children: ReactNode;
}) {
  const card = useRef<HTMLDivElement>(null);
  const held = useRef(false);
  useLayoutEffect(() => {
    const focused = document.activeElement;
    if (held.current && (focused === null || focused === document.body)) card.current?.focus();
  });
  return (
    <div className="flex flex-col gap-2">
      <h4 id={`${testId}-title`} className="text-[11px] font-semibold text-dim">
        {name}
      </h4>
      <div
        ref={card}
        tabIndex={-1}
        role="group"
        aria-labelledby={`${testId}-title`}
        data-testid={testId}
        aria-live="polite"
        onFocus={() => {
          held.current = true;
        }}
        onBlur={({ relatedTarget }) => {
          if (relatedTarget !== null) held.current = false;
        }}
        className="overflow-hidden rounded-[10px] border border-line bg-raised outline-none"
      >
        {children}
      </div>
    </div>
  );
}
