import { Button } from "@base-ui/react/button";
import { useEffect, useState } from "react";
import type { UsageLimit, UsageLimits } from "../../shared/bridge-contract.ts";
import type { ProfileTool } from "../../shared/profiles.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { invoke } from "../bridge/bridge-client.ts";
import { rowLook, rowRing } from "../ui/row-look.ts";
import { useSharedNow } from "../ui/shared-now.ts";
import { Tooltip } from "../ui/tooltip.tsx";
import { toolNames } from "./account-lines.tsx";
import { currentLimits, limitsSentence, nearlyFull, resetWords } from "./usage-words.ts";

interface UsageMetersProps {
  tool: ProfileTool;
  profile: string | null;
  limits: UsageLimits | null;
  held: boolean;
  onOpen: () => void;
}

const blocks = Array.from({ length: 20 }, (_, index) => index);

function tone({ used }: UsageLimit): string {
  return used >= nearlyFull ? "text-sigfg" : "text-fg2";
}

function Bar({ limit }: { limit: UsageLimit }) {
  const filled = limit.used === 0 ? 0 : Math.max(1, Math.round(limit.used / 5));
  return (
    <span
      aria-hidden="true"
      className={`grid h-[6px] flex-1 grid-cols-20 gap-px forced-color-adjust-none ${tone(limit)}`}
    >
      {blocks.map((block) => (
        <i key={block} className={`rounded-[1px] ${block < filled ? "bg-current" : "bg-ctl"}`} />
      ))}
    </span>
  );
}

function Share({ limit }: { limit: UsageLimit }) {
  return (
    <span className={`min-w-[29px] text-right font-pixel text-[12px] ${tone(limit)}`}>
      {limit.used}%
    </span>
  );
}

function MeterRow({
  label,
  limit,
  name,
  now,
}: {
  label: string;
  limit: UsageLimit | null;
  name: string;
  now: number;
}) {
  if (limit === null) return null;
  if (limit.used >= 100 && limit.resets !== null) {
    return (
      <span className="flex h-[15px] items-center justify-between gap-2 whitespace-nowrap">
        <span className="truncate text-[12px] text-dim">{name}</span>
        <span className="font-pixel text-[12px] text-sigfg uppercase">
          Full until {resetWords(limit.resets, now)}
        </span>
      </span>
    );
  }
  return (
    <span className="flex h-[15px] items-center gap-[5px]">
      <span
        className={`w-[34px] font-pixel text-[12px] ${limit.used >= nearlyFull ? "text-sigfg" : "text-dim"}`}
      >
        {label}
      </span>
      <Bar limit={limit} />
      <Share limit={limit} />
    </span>
  );
}

export function UsageMeters({ tool, profile, limits: read, held, onOpen }: UsageMetersProps) {
  const now = useSharedNow();
  const limits = currentLimits(read, now);
  if (limits === null) return null;
  const name = toolNames[tool];
  const account = profile === null ? name : `${name}, ${visibleText(profile)} profile`;
  const words = `${account}. ${limitsSentence(limits, now)}`;
  return (
    <Tooltip text={words}>
      <Button
        type="button"
        disabled={held}
        focusableWhenDisabled
        aria-label={`Usage limits. ${words}`}
        data-testid="usage-limits"
        data-tool={tool}
        onClick={onOpen}
        className={`mb-[2px] flex w-full flex-col justify-center px-2 py-[5px] text-left leading-none data-disabled:opacity-[0.38] ${rowLook(false)} ${rowRing}`}
      >
        <MeterRow label="5H" limit={limits.hours} name={name} now={now} />
        <MeterRow label="WEEK" limit={limits.week} name={name} now={now} />
      </Button>
    </Tooltip>
  );
}

export function AccountLimits({
  id,
  tool,
  testId,
}: {
  id: string | null;
  tool: ProfileTool;
  testId: string;
}) {
  const now = useSharedNow();
  const [read, setRead] = useState<UsageLimits | null>(null);
  useEffect(() => {
    let current = true;
    void invoke("profiles.limits", { id, tool, fresh: true }).then((result) => {
      if (current && result.ok) setRead(result.value.limits);
    });
    return () => {
      current = false;
    };
  }, [id, tool]);
  const limits = currentLimits(read, now);
  if (limits === null) return null;
  const rows = [
    ["5 hours", limits.hours],
    ["Week", limits.week],
  ] as const;
  return (
    <div data-testid={testId} className="mt-1 flex flex-col gap-1 text-[12px] text-dim">
      {rows.map(
        ([label, limit]) =>
          limit !== null && (
            <div key={label} className="flex items-center gap-[10px]">
              <span className="w-[52px] flex-none">{label}</span>
              <span className="flex w-[120px] flex-none items-center">
                <Bar limit={limit} />
              </span>
              <Share limit={limit} />
              {limit.resets !== null && (
                <span className="whitespace-nowrap">Resets {resetWords(limit.resets, now)}</span>
              )}
            </div>
          ),
      )}
    </div>
  );
}
