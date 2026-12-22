import type { ReactNode } from "react";
import type { CloudCopyView } from "../../shared/bridge-contract.ts";
import { pixelLabel } from "../sessions/session-pixel.ts";
import { Icon } from "../ui/icon.tsx";
import { rowRing } from "../ui/row-look.ts";
import { useSharedNow } from "../ui/shared-now.ts";
import { StatusPixel, type PixelState } from "../ui/status-pixel.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { copyReadout, stateNames } from "./cloud-words.ts";

export const thisComputer = navigator.userAgent.includes("Mac") ? "This Mac" : "This computer";

export function CopyReadout({ copy }: { copy: CloudCopyView }) {
  const now = useSharedNow();
  return (
    <span
      data-testid="cloud-readout"
      className={`font-pixel text-[11px] uppercase ${copy.state === "failed" ? "text-sigfg" : "text-dim"}`}
    >
      {copyReadout(copy, now)}
    </span>
  );
}

export function CloudBadge({ shown, children }: { shown: boolean; children: ReactNode }) {
  if (!shown) return children;
  return (
    <span className="relative flex" data-testid="cloud-badge">
      {children}
      <span className="absolute -right-[5px] -bottom-[4px] flex size-[14px] items-center justify-center rounded-[4px] border border-line bg-bg text-fg2">
        <Icon name="cloud" size={9} />
      </span>
    </span>
  );
}

export function TuckedCard({
  name,
  testId,
  copy,
  cloudInFront,
  branch,
  pixel,
  count,
  onSwap,
}: {
  name: string;
  testId: string;
  copy: CloudCopyView;
  cloudInFront: boolean;
  branch: string | null;
  pixel: PixelState;
  count: number;
  onSwap: () => void;
}) {
  const place = cloudInFront ? thisComputer : "Cloud";
  const failed = !cloudInFront && copy.state === "failed";
  return (
    <button
      type="button"
      data-testid={`tucked-${testId}`}
      data-place={cloudInFront ? "local" : "cloud"}
      aria-label={[
        `${name}, ${place}`,
        cloudInFront ? undefined : stateNames[copy.state],
        count > 0 ? pixelLabel(pixel) : undefined,
      ]
        .filter(Boolean)
        .join(", ")}
      onClick={onSwap}
      className={`relative mx-[10px] -mt-[2px] mb-[3px] flex h-[25px] flex-none items-center gap-[7px] rounded-b-[8px] border border-t-0 px-[10px] text-left text-[12px] hover:bg-hover ${rowRing} ${failed ? "border-[color-mix(in_srgb,var(--signal)_50%,var(--line))] text-sigfg" : "border-line text-fg2"}`}
    >
      <Icon name={cloudInFront ? "computer" : "cloud"} size={12} />
      <span className="min-w-0 flex-1 truncate">{failed ? "Couldn't start" : place}</span>
      {count > 0 && (
        <span className="flex flex-none items-center gap-[5px] font-pixel text-[11px] text-dim">
          <StatusPixel state={pixel} size={6} />
          {count}
        </span>
      )}
      {cloudInFront ? (
        branch !== null && (
          <span className="max-w-[45%] truncate font-mono text-[11px] text-dim">
            <VisibleName text={branch} />
          </span>
        )
      ) : (
        <CopyReadout copy={copy} />
      )}
    </button>
  );
}
